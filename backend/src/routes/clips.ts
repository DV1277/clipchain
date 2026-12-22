import { Router } from 'express';
import { ApiError, asyncRoute } from '../lib/errors.ts';
import { CATEGORIES, body, clipId, invalid, oneOf, text, wallet } from '../lib/validate.ts';
import { clipView } from '../clips/view.ts';
import { DAY_MS } from '../clips/retention.ts';
import { lock } from '../db/index.ts';

export default function clipRoutes({ db, storage, config, clock, limiter, hashIp, pipeline }) {
  const router = Router();
  const { limits } = config;

  async function loadClip(id) {
    const { rows } = await db.query('SELECT * FROM clips WHERE id = $1', [id]);
    if (!rows[0]) throw new ApiError(404, 'not_found', 'There is no clip with that id.');
    return rows[0];
  }

  const alreadySubmitted = () => new ApiError(409, 'already_submitted', 'This clip has already been submitted.');

  router.get('/clips/:id', asyncRoute(async (req, res) => {
    const clip = await loadClip(clipId(req.params.id));
    const { rows } = await db.query('SELECT * FROM claims WHERE clip_id = $1', [clip.id]);
    res.json(clipView(clip, rows[0], config.solana.cluster));
  }));

  router.post('/clips/:id/process', limiter('process', { perHour: 30 }), asyncRoute(async (req, res) => {
    const id = clipId(req.params.id);
    const input = body(req);
    const details = {
      title: text(input.title, 'title', { max: 120, required: true }),
      category: oneOf(input.category, 'category', CATEGORIES),
      location: text(input.location, 'location', { max: 120 }),
      walletAddress: readWallet(input.walletAddress),
    };
    if (input.rightsConfirmed !== true) throw invalid('Confirm that you have the rights to this clip.');

    const clip = await loadClip(id);
    if (clip.status !== 'awaiting_upload') throw alreadySubmitted();
    const size = await checkStoredObject(clip);
    const started = await start(clip, size, details, await hashIp(req.ip));
    pipeline.kick();
    res.status(202).json(clipView(started, null, config.solana.cluster));
  }));

  // Demo mode has to be asked for with an explicit null, so that a client bug
  // cannot quietly turn a paid submission into a demo.
  function readWallet(value) {
    if (value === undefined) throw invalid('walletAddress is required. Send null to try a clip without a wallet.');
    return value === null ? null : wallet(value);
  }

  // The size in POST /uploads was only a claim. This is the real one.
  async function checkStoredObject(clip) {
    const object = clip.storage_deleted_at ? null : await storage.head(clip.storage_key);
    if (!object) throw new ApiError(409, 'upload_missing', 'The video has not been uploaded yet, or the upload has expired.');
    if (object.size > limits.maxClipBytes) {
      await storage.delete(clip.storage_key);
      throw new ApiError(413, 'clip_too_large', 'This file is larger than the upload limit.');
    }
    if (object.size === 0) throw new ApiError(400, 'invalid_request', 'The uploaded file is empty.');
    return object.size;
  }

  // Counting and starting happen under one lock, so parallel requests cannot
  // slip past the daily limits. The total limit is what caps AI spending.
  const start = (clip, size, details, ipHash) => db.transaction(async (tx) => {
    await lock(tx, 'submissions');
    const now = clock();
    const { rows: [counts] } = await tx.query(
      `SELECT COUNT(*)::bigint AS total,
              COUNT(*) FILTER (WHERE ip_hash = $2)::bigint AS ip,
              COUNT(*) FILTER (WHERE wallet_address = $3)::bigint AS wallet
       FROM clips WHERE status <> 'awaiting_upload' AND created_at > $1`,
      [new Date(now.getTime() - DAY_MS), ipHash, details.walletAddress],
    );
    const limitReached = (message) => new ApiError(429, 'daily_limit_reached', message);
    if (counts.total >= limits.clipsPerDayTotal) throw limitReached('Clipchain has scored its maximum number of clips for today. Please try again tomorrow.');
    if (counts.ip >= limits.clipsPerIpPerDay) throw limitReached(`You can submit ${limits.clipsPerIpPerDay} clips a day. Please try again tomorrow.`);
    if (details.walletAddress && counts.wallet >= limits.clipsPerWalletPerDay) throw limitReached(`A wallet can submit ${limits.clipsPerWalletPerDay} clips a day. Please try again tomorrow.`);

    const { rows } = await tx.query(
      `UPDATE clips SET status = 'processing', title = $2, category = $3, location = $4, wallet_address = $5,
         demo = $6, size_bytes = $7, ip_hash = $8, created_at = $9, delete_after = $10
       WHERE id = $1 AND status = 'awaiting_upload' RETURNING *`,
      [clip.id, details.title, details.category, details.location, details.walletAddress,
        details.walletAddress === null, size, ipHash, now, new Date(now.getTime() + limits.retentionDays * DAY_MS)],
    );
    if (!rows.length) throw alreadySubmitted();
    await pipeline.enqueue(clip.id, tx);
    return rows[0];
  });

  return router;
};
