import fs from 'fs';
import { pipeline as pipe } from 'stream/promises';
import { Router } from 'express';
import { ApiError, asyncRoute } from '../lib/errors.ts';
import { CATEGORIES, body, clipId, invalid, oneOf, sourceKeyInput, text, trimPoints, wallet } from '../lib/validate.ts';
import { isOwner, ownedByAnother, presentClip } from '../clips/view.ts';
import { DAY_MS } from '../clips/retention.ts';
import { lock } from '../db/index.ts';

export default function clipRoutes({ db, storage, config, clock, logger, limiter, hashIp, pipeline }) {
  const router = Router();
  const { limits } = config;

  const noClip = () => new ApiError(404, 'not_found', 'There is no clip with that id.');
  const alreadySubmitted = () => new ApiError(409, 'already_submitted', 'This clip has already been submitted.');

  async function loadClip(id) {
    const { rows } = await db.query('SELECT * FROM clips WHERE id = $1', [id]);
    if (!rows[0]) throw noClip();
    return rows[0];
  }

  // Every clip leaves through here. What it shows depends on who is asking, so
  // no cache may keep it.
  async function send(req, res, status, clip, claim = null) {
    const view = await presentClip(clip, claim, { config, storage, userId: req.userId ?? null });
    res.status(status).set('Cache-Control', 'private, no-store').json(view);
  }

  router.get('/clips/:id', asyncRoute(async (req, res) => {
    const clip = await loadClip(clipId(req.params.id));
    const { rows } = await db.query('SELECT * FROM claims WHERE clip_id = $1', [clip.id]);
    await send(req, res, 200, clip, rows[0]);
  }));

  router.get('/clips/:id/still', asyncRoute(async (req, res) => {
    const clip = await loadClip(clipId(req.params.id));
    const none = () => new ApiError(404, 'not_found', 'There is no still frame here.');
    if (!isOwner(clip, req.userId ?? null) || !clip.still_key) throw none();
    const link = await storage.presignGet(clip.still_key);
    // same-site lets the website show it in an <img> from the API's own site.
    res.set({ 'Cache-Control': 'private, no-store', 'Cross-Origin-Resource-Policy': 'same-site' });
    if (link.url) return res.redirect(302, link.url);
    if (!await storage.head(clip.still_key)) throw none();
    res.type('image/jpeg');
    await pipe(fs.createReadStream(link.path), res);
  }));

  router.post('/clips/:id/score', limiter('score', { perHour: 30 }), asyncRoute(async (req, res) => {
    const id = clipId(req.params.id);
    const input = body(req);
    if (input.confirmed !== true) throw invalid('Confirm that you filmed this clip and are 18 or older.');
    const trim = trimPoints(input, limits.maxClipSeconds);
    const declaredSourceKey = sourceKeyInput(input.sourceKey);
    const userId = req.userId ?? null;

    const clip = await loadClip(id);
    if (ownedByAnother(clip, userId)) throw noClip();
    if (clip.status !== 'awaiting_upload') throw alreadySubmitted();
    const size = await checkStoredObject(clip);
    // No title or category: the models name the clip. No wallet: that is asked
    // for when a bounty is claimed. So it is never a demo clip.
    const started = await start(clip, size, await hashIp(req.ip), {
      title: null, titleSource: null, category: null, location: null, walletAddress: null, demo: false,
      userId, trimStart: trim.start, trimEnd: trim.end, declaredSourceKey,
      temporary: Boolean(req.user?.isTemporary),
    });
    pipeline.kick();
    await send(req, res, 202, started);
  }));

  // The old website's way in. It goes when that website does.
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
    // The old website sends no sign-in, so only a different account is refused.
    if (req.userId && ownedByAnother(clip, req.userId)) throw noClip();
    if (clip.status !== 'awaiting_upload') throw alreadySubmitted();
    const size = await checkStoredObject(clip);
    const started = await start(clip, size, await hashIp(req.ip), {
      ...details, titleSource: 'owner', demo: details.walletAddress === null,
      userId: clip.user_id, trimStart: null, trimEnd: null, declaredSourceKey: null,
    });
    pipeline.kick();
    await send(req, res, 202, started);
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
  async function start(clip, size, ipHash, fields) {
    const started = await db.transaction(async (tx) => {
      await lock(tx, 'submissions');
      const now = clock();
      const { rows: [counts] } = await tx.query(
        `SELECT COUNT(*)::bigint AS total,
                COUNT(*) FILTER (WHERE ip_hash = $2)::bigint AS ip,
                COUNT(*) FILTER (WHERE wallet_address = $3)::bigint AS wallet,
                COUNT(*) FILTER (WHERE user_id = $4)::bigint AS account
         FROM clips WHERE status <> 'awaiting_upload' AND created_at > $1`,
        [new Date(now.getTime() - DAY_MS), ipHash, fields.walletAddress, fields.userId],
      );
      const limitReached = (message) => new ApiError(429, 'daily_limit_reached', message);
      if (counts.total >= limits.clipsPerDayTotal) throw limitReached('Clipchain has scored its maximum number of clips for today. Please try again tomorrow.');
      if (counts.ip >= limits.clipsPerIpPerDay) throw limitReached(`You can submit ${limits.clipsPerIpPerDay} clips a day. Please try again tomorrow.`);
      if (fields.walletAddress && counts.wallet >= limits.clipsPerWalletPerDay) throw limitReached(`A wallet can submit ${limits.clipsPerWalletPerDay} clips a day. Please try again tomorrow.`);
      if (fields.userId && counts.account >= limits.clipsPerWalletPerDay) throw limitReached(`An account can submit ${limits.clipsPerWalletPerDay} clips a day. Please try again tomorrow.`);
      // Before signing in (plan 9.9): one clip per browser, and a few per
      // network address a day, so new temporary accounts are not a way round.
      if (fields.temporary) {
        const { rows: [before] } = await tx.query(
          `SELECT COUNT(*) FILTER (WHERE user_id = $1)::bigint AS account,
                  COUNT(*) FILTER (WHERE ip_hash = $2 AND created_at > $3
                    AND user_id IN (SELECT id FROM users WHERE is_temporary))::bigint AS ip
           FROM clips WHERE status <> 'awaiting_upload'`,
          [fields.userId, ipHash, new Date(now.getTime() - DAY_MS)],
        );
        if (before.account >= limits.clipsBeforeSignIn || before.ip >= limits.clipsPerIpBeforeSignIn) {
          throw new ApiError(403, 'sign_in_required', 'Sign in to feed the machine another clip.');
        }
      }

      // The job is added in the same transaction, so a clip is never left
      // processing with nothing to process it.
      const { rows } = await tx.query(
        `UPDATE clips SET status = 'processing', title = $2, title_source = $3, category = $4, location = $5,
           wallet_address = $6, demo = $7, size_bytes = $8, ip_hash = $9, created_at = $10, delete_after = $11,
           user_id = $12, trim_start = $13, trim_end = $14, consented_at = $10, declared_source_key = $15
         WHERE id = $1 AND status = 'awaiting_upload' RETURNING *`,
        [clip.id, fields.title, fields.titleSource, fields.category, fields.location,
          fields.walletAddress, fields.demo, size, ipHash, now, new Date(now.getTime() + limits.retentionDays * DAY_MS),
          fields.userId, fields.trimStart, fields.trimEnd, fields.declaredSourceKey],
      );
      if (!rows.length) throw alreadySubmitted();
      await pipeline.enqueue(clip.id, tx);
      return rows[0];
    });
    // A multipart upload left open (the single PUT was used) is of no use now.
    if (started.upload_id) {
      try {
        await storage.abortMultipart(started.storage_key, started.upload_id);
        await db.query('UPDATE clips SET upload_id = NULL WHERE id = $1', [started.id]);
      } catch (err) {
        logger.error(`[clips] could not close the upload of ${started.id}:`, err.message);
      }
    }
    return started;
  }

  return router;
};
