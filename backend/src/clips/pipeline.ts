import fs from 'fs';
import path from 'path';
import { createHash, randomUUID } from 'crypto';
import { lock } from '../db/index.ts';
import { text } from '../lib/validate.ts';
import { payoutFor } from './bounty.ts';
import { findDuplicate, findExact, findSameSource } from './duplicates.ts';
import { fileSourceKey } from './source.ts';
import { CLASSES } from '../scoring/baselines.ts';
import { STAGE_NAMES } from './view.ts';
import * as defaultVideo from './video.ts';
import { stillKeyFor } from './keys.ts';
import { detectFlashes as defaultDetectFlashes } from '../watch/flashes.ts';
import { createWatchFiles } from '../watch/files.ts';
import { COPY_OPEN, createCopies } from '../watch/copies.ts';
import { queueNotification } from '../notify/outbox.ts';
import { createNotifier } from '../notify/send.ts';

const CONCURRENCY = 2;
const LEASE_MS = 90 * 1000; // a dead worker's job is free again after this long
const HEARTBEAT_MS = 30 * 1000;
const RETRY_AFTER_MS = 60 * 1000;
const POLL_MS = 2000;
const MAX_ATTEMPTS = 3;
const VIDEO_TYPES = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' };
const ANALYSIS_TIMEOUT_MS = 15 * 60 * 1000; // converting waits its turn, so this covers two conversions and both models
const STALE_TMP_MS = 60 * 60 * 1000;
const SWEEP_MS = 10 * 60 * 1000; // shared copies: see watch/copies.ts
const TRY_AGAIN = 'Something went wrong on our side while processing this clip. Nothing was paid. Please upload it again.';

// Ends processing early with a result the user can act on.
class Rejection extends Error {
  status: string;
  duplicate: { id: string; kind: string; similarity: number } | null;

  constructor(status: string, message: string, duplicate = null) {
    super(message);
    this.status = status;
    this.duplicate = duplicate;
  }
}

function toRejection(err) {
  if (err instanceof Rejection) return err;
  if (err.code === 'not_a_video') return new Rejection('unscorable', 'This file could not be read as a video.');
  return new Rejection('error', TRY_AGAIN);
}

// The part of the uploaded file to score, from the owner's trim points. `whole`
// means nothing needs cutting, so the file is scored byte for byte.
function keptPart({ trim_start, trim_end }, durationSeconds) {
  const start = trim_start ?? 0;
  const end = Math.min(trim_end ?? durationSeconds, durationSeconds);
  if (trim_start === null && trim_end === null) return { start: 0, end: durationSeconds, whole: true };
  return { start, end, whole: start <= 0.05 && end >= durationSeconds - 0.05 };
}

// The name both models' answers stand behind, or null when they do not agree on
// how rare the clip is. It comes from the model the score leans towards: the one
// that chose the lower class, then the surer one.
function modelTitle(receipt) {
  if (!['exact', 'adjacent'].includes(receipt?.agreement)) return null;
  const rank = (m) => CLASSES.findIndex((c) => c.id === m.frequencyClass);
  const [model] = [...(receipt.models || [])].sort((a, b) => rank(a) - rank(b) || b.confidence - a.confidence);
  // Model text is untrusted: the same cleaning as a typed title.
  const name = typeof model?.eventType === 'string' ? model.eventType.slice(0, 120) : '';
  return text(name, 'title', { max: 120 });
}

// Where the cut file of an upload goes. The name follows from the original's, so
// a retried job writes the same object again.
function trimmedKeyFor(originalKey, extension) {
  const hex = createHash('sha256').update(`trimmed:${originalKey}`).digest('hex');
  return `clips/${[hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join('-')}${extension}`;
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// `work: false` gives a pipeline that only adds jobs, for an API that leaves
// scoring to a separate worker process.
// `video` cuts and takes stills (clips/video.ts). Tests stand in for it, and
// then flashing is only checked if they give `video.flashes`.
function createPipeline({
  db, storage, analyzer, config, clock, logger, video = defaultVideo, work = true, pollMs = POLL_MS,
  detectFlashes = video === defaultVideo ? defaultDetectFlashes : (video as any).flashes,
  watchFiles = createWatchFiles({ db, storage, config, logger, clock }),
  // Sends what finished clips put in the outbox, in whichever process runs this.
  notifier = createNotifier({ db, config, clock, logger, pollMs: pollMs > 0 ? undefined : 0 }),
}) {
  const { limits, bounty } = config;
  const copies = createCopies({ db, storage, files: watchFiles, config, clock, logger });
  // The kinds of job, and what keeps one open: it is done when its own query on
  // the clip ($2) finds nothing left to do.
  const kinds = {
    score: { run: (job) => run(job.clip_id), open: `SELECT 1 FROM clips WHERE id = $2 AND status = 'processing'` },
    copy: { run: (job) => copies.run(job), open: COPY_OPEN },
  };
  const matcher = () => ({ similarity: analyzer.similarity, threshold: analyzer.NEAR_DUPLICATE_THRESHOLD });

  // ---- queue ----------------------------------------------------------------
  // Jobs live in the database, so the API that accepts a clip and the worker
  // that scores it can be different processes, and a crash loses nothing.
  let active = 0;
  let taking = false;
  let stopped = !work;
  let poll = null;
  let heartbeat = null;
  let sweeper = null;
  const mine = new Map(); // job id -> clip id, for the jobs this process holds

  // Adds a job. Pass the transaction that made the change the job is for (a
  // clip set to 'processing', say), so it can never be left with no job.
  async function enqueue(id, conn = db, kind: keyof typeof kinds = 'score') {
    await conn.query(
      `INSERT INTO jobs (kind, clip_id, run_after) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [kind, id, clock()],
    );
    if (conn === db) kick();
  }

  const sweep = () => copies.sweep((id) => enqueue(id, db, 'copy'))
    .catch((err) => logger.error('[watch] sweep failed:', err.message));

  // Looks for work now instead of at the next poll.
  function kick() {
    if (!stopped) setImmediate(pump);
  }

  async function take() {
    const now = clock();
    const { rows } = await db.query(
      `UPDATE jobs SET state = 'running', attempts = attempts + 1, locked_until = $2
       WHERE id = (
         SELECT id FROM jobs
         WHERE kind = ANY($3::text[]) AND ((state = 'waiting' AND run_after <= $1) OR (state = 'running' AND locked_until < $1))
         ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED
       ) RETURNING *`,
      [now, new Date(now.getTime() + LEASE_MS), Object.keys(kinds)],
    );
    return rows[0] ?? null;
  }

  // A scoring job is done when its clip has left 'processing'. If it has not,
  // run() could not save anything (the database was down, say), so it waits and
  // goes again. run() counts attempts and gives up after MAX_ATTEMPTS.
  async function finish(job) {
    const now = clock();
    await db.query(
      `UPDATE jobs SET locked_until = NULL, finished_at = $3,
         state = CASE WHEN EXISTS (${kinds[job.kind].open}) THEN 'waiting' ELSE 'done' END,
         run_after = $4
       WHERE id = $1`,
      [job.id, job.clip_id, now, new Date(now.getTime() + RETRY_AFTER_MS)],
    );
  }

  async function pump() {
    if (taking || stopped) return;
    taking = true;
    try {
      while (!stopped && active < CONCURRENCY) {
        const job = await take();
        if (!job) break;
        active += 1;
        mine.set(job.id, job.clip_id);
        kinds[job.kind].run(job)
          .catch((err) => logger.error(`[pipeline] the ${job.kind} job of ${job.clip_id} failed:`, err.message))
          .then(() => finish(job))
          .catch((err) => logger.error(`[pipeline] job ${job.id} could not be closed:`, err.message))
          .finally(() => {
            active -= 1;
            mine.delete(job.id);
            kick();
          });
      }
    } catch (err) {
      logger.error('[pipeline] could not read the job queue:', err.message);
    } finally {
      taking = false;
    }
  }

  // Keeps the lease on running jobs, so other workers leave them alone.
  async function renew() {
    if (!mine.size) return;
    await db.query(
      `UPDATE jobs SET locked_until = $2 WHERE id = ANY($1::bigint[]) AND state = 'running'`,
      [[...mine.keys()], new Date(clock().getTime() + LEASE_MS)],
    ).catch((err) => logger.error('[pipeline] could not renew job leases:', err.message));
  }

  // Starts working the queue: now, then every pollMs, and renews leases.
  function start() {
    stopped = false;
    if (pollMs > 0 && !poll) {
      poll = setInterval(pump, pollMs);
      poll.unref?.();
    }
    if (!heartbeat) {
      heartbeat = setInterval(renew, HEARTBEAT_MS);
      heartbeat.unref?.();
    }
    if (pollMs > 0 && !sweeper) {
      sweeper = setInterval(sweep, SWEEP_MS);
      sweeper.unref?.();
    }
    notifier.start();
    kick();
  }

  // Takes no new jobs and waits for the running ones, up to waitMs. A job cut
  // off by the wait keeps its lease until it runs out, then goes to another worker.
  async function stop(waitMs = 30_000) {
    stopped = true;
    clearInterval(poll);
    clearInterval(sweeper);
    poll = null;
    sweeper = null;
    const until = Date.now() + waitMs;
    while ((active || taking) && Date.now() < until) await sleep(20);
    clearInterval(heartbeat);
    heartbeat = null;
    await notifier.stop();
  }

  // Resolves once no job is ready or running. Used by tests and scripts.
  async function idle() {
    for (;;) {
      if (!active && !taking) {
        const { rows: [{ n }] } = await db.query(
          `SELECT COUNT(*)::int AS n FROM jobs WHERE state = 'running' OR (state = 'waiting' AND run_after <= $1)`,
          [clock()],
        );
        if (!n || stopped) return;
        kick();
      }
      await sleep(5);
    }
  }

  // ---- one clip ---------------------------------------------------------------
  // Still waiting for this job's result. A clip its owner deletes while it is
  // processed stops being wanted at any moment, so everything this worker
  // stores, and the AI calls, check it again.
  const STILL_WANTED = `status = 'processing' AND deleted_at IS NULL`;
  async function stillWanted(id) {
    const { rows } = await db.query(`SELECT 1 FROM clips WHERE id = $1 AND ${STILL_WANTED}`, [id]);
    return rows.length > 0;
  }

  async function run(id) {
    const { rows } = await db.query(
      `UPDATE clips SET attempts = attempts + 1 WHERE id = $1 AND status = 'processing' RETURNING *`,
      [id],
    );
    const clip = rows[0];
    // Deleted before this job ran, or after a worker stopped half way.
    if (!clip) return removeIfDeleted(id);

    const stages = createStageWriter(id);
    // Every temp file of this run starts with the same name, so all of them go.
    const tmpName = `clip-${randomUUID()}`;
    const filePath = path.join(config.tmpDir, `${tmpName}${path.extname(clip.storage_key)}`);
    try {
      if (clip.attempts > MAX_ATTEMPTS) throw new Error('gave up after repeated crashes');
      await fs.promises.mkdir(config.tmpDir, { recursive: true });
      await processFile(clip, filePath, stages);
    } catch (err) {
      // ffmpeg or ffprobe ran out of time, or was killed by the host: nothing
      // is known to be wrong with the video. The clip stays 'processing', so
      // its job runs again. After MAX_ATTEMPTS it is our error, never a verdict.
      if (err.interrupted && clip.attempts < MAX_ATTEMPTS) {
        logger.error(`[pipeline] ${id} was cut short and will be tried again:`, err.message);
        return;
      }
      const rejection = toRejection(err);
      if (rejection.status === 'error') logger.error(`[pipeline] ${id} failed:`, err.message);
      // Why a file could not be read, so a wrong "Couldn't read it" can be traced.
      // The message is ffprobe's or ours, never the person's data.
      else if (rejection.status === 'unscorable') (logger.warn ?? logger.error).call(logger, `[pipeline] ${id} unscorable:`, err.message);
      await stages.finish(rejection.status !== 'duplicate');
      await reject(clip, rejection);
    } finally {
      const names = await fs.promises.readdir(config.tmpDir).catch(() => []);
      await Promise.all(names.filter((name) => name.startsWith(tmpName))
        .map((name) => fs.promises.rm(path.join(config.tmpDir, name), { force: true })));
      // Deleting it removed what was stored then. This run may have added to it.
      await removeIfDeleted(id);
    }
  }

  // A deleted clip keeps no file, whatever was written after it was deleted.
  async function removeIfDeleted(id) {
    try {
      const { rows: [clip] } = await db.query(
        'SELECT storage_key, spare_key FROM clips WHERE id = $1 AND deleted_at IS NOT NULL', [id]);
      if (!clip) return;
      try {
        for (const key of [clip.storage_key, clip.spare_key, stillKeyFor(id)]) if (key) await storage.delete(key);
        await db.query('UPDATE clips SET storage_deleted_at = COALESCE(storage_deleted_at, $2), still_key = NULL WHERE id = $1', [id, clock()]);
      } catch (err) {
        // Unmarked again, so the retention job comes back for them.
        await db.query('UPDATE clips SET storage_deleted_at = NULL WHERE id = $1', [id]);
        throw err;
      }
    } catch (err) {
      logger.error(`[pipeline] could not delete the files of ${id}:`, err.message);
    }
  }

  async function processFile(clip, downloadPath, stages) {
    await stages.set('storage', 'running');
    // A run that stopped right after the cut file took over left the original.
    if (clip.trim_applied && clip.spare_key) await deleteSpare(clip.id, clip.spare_key);
    try {
      await storage.downloadTo(clip.storage_key, downloadPath, limits.maxClipBytes);
    } catch (err) {
      if (err.code === 'too_large') throw new Rejection('unscorable', 'This file is larger than the upload limit.');
      throw err;
    }
    // Refused here if another clip was cut from the same video, before any AI.
    if (!clip.upload_key) await holdSource(clip, downloadPath);
    // From here on, only the part the owner kept is looked at, and stored.
    const { filePath, durationSeconds } = await cut(clip, downloadPath);
    await saveStill(clip, filePath, durationSeconds);
    await stages.set('storage', 'done');

    await stages.set('fingerprint', 'running');
    const sha256 = await checkFile(clip, filePath);
    // An exact copy is caught here, before any AI is paid for.
    if (!clip.demo) {
      const duplicate = await findExact(db, clip.id, sha256);
      if (duplicate) throw duplicateRejection(duplicate);
    }

    // Deleted while it was being read: the models are not paid for it.
    if (!await stillWanted(clip.id)) return;

    // The models are the slow part, so the fingerprint is taken while they
    // work. Near copies are caught when the result is saved, which costs their
    // AI call but no waiting for anyone else. Both settle before the file is
    // deleted.
    const [analysis, hashes] = await Promise.allSettled([
      withTimeout(
        analyzer.analyzeClip({
          filePath,
          declaredCategory: clip.category,
          onStage: (stage, state) => stages.set(stage, state),
        }),
        ANALYSIS_TIMEOUT_MS,
        'analysis timed out',
      ),
      frameHashes(clip, filePath, stages),
      markFlashes(clip, filePath),
    ]);
    if (hashes.status === 'rejected') throw hashes.reason;
    if (analysis.status === 'rejected') throw analysis.reason;
    await stages.finish(false);
    await saveResult(clip, { clipId: clip.id, sha256, hashes: hashes.value }, analysis.value);
  }

  // For Watch, which never autoplays a flashing clip. Scoring does not need it,
  // so a failure only leaves it for the shared copy job to check.
  async function markFlashes(clip, filePath) {
    if (!detectFlashes) return;
    try {
      await db.query('UPDATE clips SET flashes = $2 WHERE id = $1', [clip.id, await detectFlashes(filePath)]);
    } catch (err) {
      logger.error(`[pipeline] could not check ${clip.id} for flashing:`, err.message);
    }
  }

  // Containers can round a 60 second clip up by a frame or two.
  function checkLength(durationSeconds) {
    if (!(durationSeconds <= limits.maxClipSeconds + 0.5)) {
      throw new Rejection('unscorable', `Clips must be ${limits.maxClipSeconds} seconds or shorter.`);
    }
  }

  // Records which video this clip is, unless another clip already holds it. The
  // lock makes sure two workers cannot both find it free.
  async function holdSource(clip, filePath) {
    const uploadKey = await fileSourceKey(filePath);
    const sourceKey = clip.declared_source_key ?? uploadKey;
    const sha256 = await analyzer.sha256File(filePath);
    await db.transaction(async (tx) => {
      await lock(tx, 'results');
      // Demo clips are never paid, so they are not checked.
      if (!clip.demo) {
        // The very same file is reported as that, the more precise answer.
        const duplicate = await findExact(tx, clip.id, sha256)
          ?? await findSameSource(tx, clip.id, [uploadKey, sourceKey]);
        if (duplicate) throw duplicateRejection(duplicate);
      }
      await tx.query('UPDATE clips SET upload_key = $2, source_key = $3 WHERE id = $1', [clip.id, uploadKey, sourceKey]);
    });
  }

  // Cuts the file to the owner's trim points. The length limit applies to the
  // part that is kept, so a longer upload with a short pick is fine.
  async function cut(clip, filePath) {
    const info = await analyzer.probe(filePath);
    // An earlier run already cut it: the stored file is the part.
    if (clip.trim_applied) return { filePath, durationSeconds: info.durationSeconds };
    const { start, end, whole } = keptPart(clip, info.durationSeconds);
    if (!(end - start >= 0.1)) throw new Rejection('unscorable', 'The part you picked is past the end of the video.');
    checkLength(end - start);
    // What was really scored: no trim at all when that is the whole file.
    await db.query('UPDATE clips SET trim_start = $2, trim_end = $3 WHERE id = $1',
      [clip.id, whole ? null : start, whole ? null : end]);
    if (whole) return { filePath, durationSeconds: info.durationSeconds };
    const outputBase = path.join(config.tmpDir, `${path.basename(filePath, path.extname(filePath))}-cut`);
    const output = await video.trim(filePath, { start, end }, info, outputBase);
    await keepOnly(clip, output);
    return { filePath: output, durationSeconds: end - start };
  }

  // Puts the cut file in the original's place and deletes the original. Each
  // step is recorded first, so a crash at any point leaves nothing untracked.
  async function keepOnly(clip, filePath) {
    const extension = path.extname(filePath);
    const key = trimmedKeyFor(clip.storage_key, extension);
    const { size } = await fs.promises.stat(filePath);
    const { rows } = await db.query(
      `UPDATE clips SET spare_key = $2 WHERE id = $1 AND NOT trim_applied AND ${STILL_WANTED} RETURNING id`, [clip.id, key]);
    if (!rows.length) return; // another worker has done it, or the clip is gone
    await storage.put(key, filePath, VIDEO_TYPES[extension]);
    const { rows: swapped } = await db.query(
      `UPDATE clips SET storage_key = $2, spare_key = storage_key, size_bytes = $3, content_type = $4, trim_applied = true
       WHERE id = $1 AND NOT trim_applied AND ${STILL_WANTED} RETURNING spare_key`,
      [clip.id, key, size, VIDEO_TYPES[extension]]);
    if (swapped.length) await deleteSpare(clip.id, swapped[0].spare_key);
    else await deleteUnused(clip.id, 'storage_key', key);
  }

  // Deletes a file just written for a clip that no longer takes it. Another
  // worker may have recorded the same name and finished: then it stays.
  async function deleteUnused(id, column: 'storage_key' | 'still_key', key) {
    const { rows } = await db.query(
      `SELECT 1 FROM clips WHERE id = $1 AND ${column} = $2 AND deleted_at IS NULL AND storage_deleted_at IS NULL`, [id, key]);
    if (!rows.length) await storage.delete(key);
  }

  // The name stays on the clip: retention deletes it once more when no upload
  // link can bring it back, which also covers a failure here.
  async function deleteSpare(id, key) {
    try {
      await storage.delete(key);
    } catch (err) {
      logger.error(`[pipeline] could not delete a replaced file of ${id}:`, err.message);
    }
  }

  // The still frame is for the owner's screens only. Scoring does not need it,
  // so a clip is not lost if it cannot be made.
  async function saveStill(clip, filePath, durationSeconds) {
    const key = stillKeyFor(clip.id);
    const output = `${filePath}.jpg`;
    try {
      await video.still(filePath, output, durationSeconds);
      await storage.put(key, output, 'image/jpeg');
      const { rows } = await db.query(
        `UPDATE clips SET still_key = $2 WHERE id = $1 AND ${STILL_WANTED} RETURNING id`, [clip.id, key]);
      if (!rows.length) await deleteUnused(clip.id, 'still_key', key);
    } catch (err) {
      logger.error(`[pipeline] no still frame for ${clip.id}:`, err.message);
    } finally {
      await fs.promises.rm(output, { force: true });
    }
  }

  async function checkFile(clip, filePath) {
    const info = await analyzer.probe(filePath);
    checkLength(info.durationSeconds);
    const sha256 = await analyzer.sha256File(filePath);
    await db.query('UPDATE clips SET duration_seconds = $2, sha256 = $3 WHERE id = $1', [clip.id, info.durationSeconds, sha256]);
    return sha256;
  }

  async function frameHashes(clip, filePath, stages) {
    const hashes = await analyzer.frameHashes(filePath);
    await db.query('UPDATE clips SET frame_hashes = $2::jsonb WHERE id = $1', [clip.id, JSON.stringify(hashes)]);
    await stages.set('fingerprint', 'done');
    return hashes;
  }

  // ---- saving -------------------------------------------------------------------
  async function saveResult(clip, print, result) {
    const scored = result.outcome === 'scored';
    if (scored && !Number.isInteger(result.scoreX10)) throw new Error('scoring returned no score');
    const payout = scored
      ? payoutFor({ demo: clip.demo, example: clip.is_example, scoreX10: result.scoreX10 }, bounty)
      : { lamports: 0, reason: 'Only scored clips can be paid.' };

    await db.transaction(async (tx) => {
      // Two copies of one clip can be analysed at the same time, and neither
      // sees the other in the first check. Saving one result at a time and
      // checking again here means only the first of them gets a verdict.
      await lock(tx, 'results');
      if (result.outcome !== 'unscorable' && !clip.demo) {
        const duplicate = await findDuplicate(tx, print, matcher());
        if (duplicate) throw duplicateRejection(duplicate);
      }
      // A title the owner typed stays. Otherwise the models' name for the event
      // is used. The category is theirs too when the owner gave none.
      await tx.query(
        `UPDATE clips SET status = $2, score_x10 = $3, receipt = $4::jsonb, payout_lamports = $5,
           payout_reason = $6, message = $7, title = COALESCE(title, $8::text),
           title_source = CASE WHEN title IS NULL AND $8::text IS NOT NULL THEN 'model' ELSE title_source END,
           category = COALESCE(category, $9::text)
         WHERE id = $1 AND status = 'processing'`,
        [clip.id, result.outcome, scored ? result.scoreX10 : null,
          result.receipt ? JSON.stringify(result.receipt) : null,
          payout.lamports, payout.reason, scored ? null : messageFor(clip, result),
          modelTitle(result.receipt), result.receipt?.category ?? null],
      );
      await queueNotification(tx, clip.id, 'score_ready', clock());
    });
  }

  // Scoring does not know about demo mode, so its "a person needs to review
  // this" would be a false promise here: demo clips are never reviewed.
  const messageFor = (clip, result) => (clip.demo && result.outcome === 'needs_review' && result.receipt?.agreement !== 'single'
    ? 'This clip has no score because the AI models could not settle it. Demo clips are not reviewed by a person.'
    : result.message);

  const DUPLICATE_MESSAGES = {
    exact: 'This exact file has already been submitted.',
    near: 'This clip looks the same as one that has already been submitted.',
    source: 'Another clip from this video has already been submitted. Each video is scored once.',
  };
  const duplicateRejection = (duplicate) => new Rejection('duplicate', DUPLICATE_MESSAGES[duplicate.kind], duplicate);

  async function reject(clip, { status, message, duplicate }) {
    const files = await db.transaction(async (tx) => {
      const { rows: [row] } = await tx.query(
        `UPDATE clips SET status = $2, message = $3, payout_lamports = 0, payout_reason = $4,
           duplicate_of = $5, duplicate_kind = $6, duplicate_similarity = $7
         WHERE id = $1 AND status = 'processing' RETURNING storage_key, spare_key`,
        [clip.id, status, message, 'Only scored clips can be paid.',
          duplicate?.id ?? null, duplicate?.kind ?? null, duplicate?.similarity ?? null],
      );
      if (row) await queueNotification(tx, clip.id, 'score_ready', clock());
      return row;
    });
    if (!files) return; // already finished elsewhere, and its files with it
    // The video has no further use. If this fails, the retention job gets it.
    try {
      await storage.delete(files.storage_key);
      if (files.spare_key) await storage.delete(files.spare_key);
      await storage.delete(stillKeyFor(clip.id));
      await db.query('UPDATE clips SET storage_deleted_at = $2, still_key = NULL WHERE id = $1', [clip.id, clock()]);
    } catch (err) {
      logger.error(`[pipeline] could not delete the video of ${clip.id}:`, err.message);
    }
  }

  // Scoring may call onStage without waiting for it, so writes are chained to
  // keep them in order.
  function createStageWriter(id) {
    const states = Object.fromEntries(STAGE_NAMES.map((name) => [name, 'pending']));
    let tail = Promise.resolve();
    const save = () => {
      const snapshot = JSON.stringify(states);
      tail = tail
        .then(() => db.query(`UPDATE clips SET stages = $2::jsonb WHERE id = $1 AND status = 'processing'`, [id, snapshot]))
        .catch((err) => logger.error(`[pipeline] could not save the progress of ${id}:`, err.message));
      return tail;
    };
    return {
      set(stage, state) {
        if (!(stage in states)) return tail;
        states[stage] = state;
        return save();
      },
      // No stage may still look active once the clip has a final status.
      finish(failed) {
        for (const name of STAGE_NAMES) {
          if (states[name] === 'running') states[name] = failed ? 'error' : 'done';
          if (states[name] === 'pending') states[name] = 'skipped';
        }
        return save();
      },
    };
  }

  // ---- boot -----------------------------------------------------------------------
  // Gives every clip that is still processing a job (clips from before the
  // job table, or from a crash between saving a clip and adding its job), then
  // starts working. Returns how many clips are processing.
  async function resume() {
    await removeStaleTempFiles();
    await db.query(
      `INSERT INTO jobs (kind, clip_id, run_after)
       SELECT 'score', c.id, $1 FROM clips c
       WHERE c.status = 'processing' AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.clip_id = c.id AND j.state <> 'done')
       ORDER BY c.created_at
       ON CONFLICT DO NOTHING`,
      [clock()],
    );
    const { rows: [{ n }] } = await db.query(`SELECT COUNT(*)::int AS n FROM clips WHERE status = 'processing'`);
    if (work) await sweep();
    if (work) start();
    return n;
  }

  // A crash skips the `finally` above. The age check leaves files alone that
  // another running server may still be using.
  async function removeStaleTempFiles() {
    const names = await fs.promises.readdir(config.tmpDir).catch(() => []);
    for (const name of names.filter((n) => n.startsWith('clip-'))) {
      const file = path.join(config.tmpDir, name);
      const stat = await fs.promises.stat(file).catch(() => null);
      if (stat && Date.now() - stat.mtimeMs > STALE_TMP_MS) await fs.promises.rm(file, { recursive: true, force: true });
    }
  }

  if (work) start();
  return { enqueue, kick, idle, resume, start, stop, sweep };
}

export { createPipeline, keptPart, modelTitle };
