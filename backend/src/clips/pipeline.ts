const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { lock } = require('../db');
const { payoutFor } = require('./bounty');
const { findDuplicate, findExact } = require('./duplicates');
const { STAGE_NAMES } = require('./view');

const CONCURRENCY = 2;
const MAX_ATTEMPTS = 3;
const ANALYSIS_TIMEOUT_MS = 15 * 60 * 1000; // converting waits its turn, so this covers two conversions and both models
const STALE_TMP_MS = 60 * 60 * 1000;
const TRY_AGAIN = 'Something went wrong on our side while processing this clip. Nothing was paid. Please upload it again.';

// Ends processing early with a result the user can act on.
class Rejection extends Error {
  constructor(status, message, duplicate = null) {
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

function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function createPipeline({ db, storage, analyzer, config, clock, logger }) {
  const { limits, bounty } = config;
  const matcher = () => ({ similarity: analyzer.similarity, threshold: analyzer.NEAR_DUPLICATE_THRESHOLD });

  // ---- queue ----------------------------------------------------------------
  const waiting = [];
  const known = new Set();
  let active = 0;
  let idleWaiters = [];

  function pump() {
    while (active < CONCURRENCY && waiting.length) {
      const id = waiting.shift();
      active += 1;
      run(id)
        .catch((err) => logger.error(`[pipeline] ${id} could not be saved:`, err.message))
        .finally(() => {
          active -= 1;
          known.delete(id);
          pump();
        });
    }
    if (active === 0 && waiting.length === 0) {
      idleWaiters.forEach((resolve) => resolve());
      idleWaiters = [];
    }
  }

  function enqueue(id) {
    if (known.has(id)) return;
    known.add(id);
    waiting.push(id);
    pump();
  }

  const idle = () => (active === 0 && waiting.length === 0
    ? Promise.resolve()
    : new Promise((resolve) => { idleWaiters.push(resolve); }));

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
  async function resume() {
    await removeStaleTempFiles();
    const { rows } = await db.query(`SELECT id FROM clips WHERE status = 'processing' ORDER BY created_at`);
    rows.forEach((row) => enqueue(row.id));
    return rows.length;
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

  return { enqueue, idle, resume };
}

module.exports = { createPipeline };
