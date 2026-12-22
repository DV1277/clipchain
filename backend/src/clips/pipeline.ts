import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { lock } from '../db/index.ts';
import { payoutFor } from './bounty.ts';
import { findDuplicate, findExact } from './duplicates.ts';
import { STAGE_NAMES } from './view.ts';

const CONCURRENCY = 2;
const LEASE_MS = 90 * 1000; // a dead worker's job is free again after this long
const HEARTBEAT_MS = 30 * 1000;
const RETRY_AFTER_MS = 60 * 1000;
const POLL_MS = 2000;
const MAX_ATTEMPTS = 3;
const ANALYSIS_TIMEOUT_MS = 15 * 60 * 1000; // converting waits its turn, so this covers two conversions and both models
const STALE_TMP_MS = 60 * 60 * 1000;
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
function createPipeline({ db, storage, analyzer, config, clock, logger, work = true, pollMs = POLL_MS }) {
  const { limits, bounty } = config;
  const matcher = () => ({ similarity: analyzer.similarity, threshold: analyzer.NEAR_DUPLICATE_THRESHOLD });

  // ---- queue ----------------------------------------------------------------
  // Jobs live in the database, so the API that accepts a clip and the worker
  // that scores it can be different processes, and a crash loses nothing.
  let active = 0;
  let taking = false;
  let stopped = !work;
  let poll = null;
  let heartbeat = null;
  const mine = new Map(); // job id -> clip id, for the jobs this process holds

  // Adds a scoring job. Pass the transaction that set the clip to
  // 'processing', so a clip can never be left processing with no job.
  async function enqueue(id, conn = db) {
    await conn.query(
      `INSERT INTO jobs (kind, clip_id, run_after) VALUES ('score', $1, $2) ON CONFLICT DO NOTHING`,
      [id, clock()],
    );
    if (conn === db) kick();
  }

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
         WHERE kind = 'score' AND ((state = 'waiting' AND run_after <= $1) OR (state = 'running' AND locked_until < $1))
         ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED
       ) RETURNING *`,
      [now, new Date(now.getTime() + LEASE_MS)],
    );
    return rows[0] ?? null;
  }

  // A job is done when its clip has left 'processing'. If it has not, run()
  // could not save anything (the database was down, say), so it waits and
  // goes again. run() counts attempts and gives up after MAX_ATTEMPTS.
  async function finish(job) {
    const now = clock();
    await db.query(
      `UPDATE jobs SET locked_until = NULL, finished_at = $3,
         state = CASE WHEN EXISTS (SELECT 1 FROM clips WHERE id = $2 AND status = 'processing') THEN 'waiting' ELSE 'done' END,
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
        run(job.clip_id)
          .catch((err) => logger.error(`[pipeline] ${job.clip_id} could not be saved:`, err.message))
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
    kick();
  }

  // Takes no new jobs and waits for the running ones, up to waitMs. A job cut
  // off by the wait keeps its lease until it runs out, then goes to another worker.
  async function stop(waitMs = 30_000) {
    stopped = true;
    clearInterval(poll);
    poll = null;
    const until = Date.now() + waitMs;
    while ((active || taking) && Date.now() < until) await sleep(20);
    clearInterval(heartbeat);
    heartbeat = null;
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
  async function run(id) {
    const { rows } = await db.query(
      `UPDATE clips SET attempts = attempts + 1 WHERE id = $1 AND status = 'processing' RETURNING *`,
      [id],
    );
    const clip = rows[0];
    if (!clip) return;

    const stages = createStageWriter(id);
    const filePath = path.join(config.tmpDir, `clip-${randomUUID()}${path.extname(clip.storage_key)}`);
    try {
      if (clip.attempts > MAX_ATTEMPTS) throw new Error('gave up after repeated crashes');
      await fs.promises.mkdir(config.tmpDir, { recursive: true });
      await processFile(clip, filePath, stages);
    } catch (err) {
      const rejection = toRejection(err);
      if (rejection.status === 'error') logger.error(`[pipeline] ${id} failed:`, err.message);
      await stages.finish(rejection.status !== 'duplicate');
      await reject(clip, rejection);
    } finally {
      await fs.promises.rm(filePath, { force: true });
    }
  }

  async function processFile(clip, filePath, stages) {
    await stages.set('storage', 'running');
    try {
      await storage.downloadTo(clip.storage_key, filePath, limits.maxClipBytes);
    } catch (err) {
      if (err.code === 'too_large') throw new Rejection('unscorable', 'This file is larger than the upload limit.');
      throw err;
    }
    await stages.set('storage', 'done');

    await stages.set('fingerprint', 'running');
    const sha256 = await checkFile(clip, filePath);
    // An exact copy is caught here, before any AI is paid for.
    if (!clip.demo) {
      const duplicate = await findExact(db, clip.id, sha256);
      if (duplicate) throw duplicateRejection(duplicate);
    }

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
    ]);
    if (hashes.status === 'rejected') throw hashes.reason;
    if (analysis.status === 'rejected') throw analysis.reason;
    await stages.finish(false);
    await saveResult(clip, { clipId: clip.id, sha256, hashes: hashes.value }, analysis.value);
  }

  async function checkFile(clip, filePath) {
    const info = await analyzer.probe(filePath);
    // Containers can round a 60 second clip up by a frame or two.
    if (!(info.durationSeconds <= limits.maxClipSeconds + 0.5)) {
      throw new Rejection('unscorable', `Clips must be ${limits.maxClipSeconds} seconds or shorter.`);
    }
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
      ? payoutFor({ demo: clip.demo, scoreX10: result.scoreX10 }, bounty)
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
      await tx.query(
        `UPDATE clips SET status = $2, score_x10 = $3, receipt = $4::jsonb, payout_lamports = $5,
           payout_reason = $6, message = $7
         WHERE id = $1 AND status = 'processing'`,
        [clip.id, result.outcome, scored ? result.scoreX10 : null,
          result.receipt ? JSON.stringify(result.receipt) : null,
          payout.lamports, payout.reason, scored ? null : messageFor(clip, result)],
      );
    });
  }

  // Scoring does not know about demo mode, so its "a person needs to review
  // this" would be a false promise here: demo clips are never reviewed.
  const messageFor = (clip, result) => (clip.demo && result.outcome === 'needs_review' && result.receipt?.agreement !== 'single'
    ? 'This clip has no score because the AI models could not settle it. Demo clips are not reviewed by a person.'
    : result.message);

  const duplicateRejection = (duplicate) => new Rejection('duplicate', duplicate.kind === 'exact'
    ? 'This exact file has already been submitted.'
    : 'This clip looks the same as one that has already been submitted.', duplicate);

  async function reject(clip, { status, message, duplicate }) {
    await db.query(
      `UPDATE clips SET status = $2, message = $3, payout_lamports = 0, payout_reason = $4,
         duplicate_of = $5, duplicate_kind = $6, duplicate_similarity = $7
       WHERE id = $1 AND status = 'processing'`,
      [clip.id, status, message, 'Only scored clips can be paid.',
        duplicate?.id ?? null, duplicate?.kind ?? null, duplicate?.similarity ?? null],
    );
    // The video has no further use. If this fails, the retention job gets it.
    try {
      await storage.delete(clip.storage_key);
      await db.query('UPDATE clips SET storage_deleted_at = $2 WHERE id = $1', [clip.id, clock()]);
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
  return { enqueue, kick, idle, resume, start, stop };
}

export { createPipeline };
