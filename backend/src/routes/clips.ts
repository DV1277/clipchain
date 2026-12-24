import fs from 'fs';
import { pipeline as pipe } from 'stream/promises';
import { Router } from 'express';
import { ApiError, asyncRoute } from '../lib/errors.ts';
import { body, clipId, invalid, sourceKeyInput, trimPoints } from '../lib/validate.ts';
import { isOwner, ownedByAnother, presentClip } from '../clips/view.ts';
import { DAY_MS } from '../clips/retention.ts';
import { pageHidden } from '../watch/hidden.ts';
import { lock } from '../db/index.ts';

export default function clipRoutes({ db, storage, config, clock, logger, limiter, hashIp, pipeline, submitters }) {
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
  async function send(req, res, status, clip, claim = null, hidden = false) {
    const view = await presentClip(clip, claim, { config, storage, userId: req.userId ?? null });
    res.status(status).set('Cache-Control', 'private, no-store').json(hidden ? { ...view, hiddenFromOthers: true } : view);
  }

  router.get('/clips/:id', asyncRoute(async (req, res) => {
    const clip = await loadClip(clipId(req.params.id));
    // Hidden for a report: to anyone else it looks like a clip that is not
    // there. The owner still sees it, and can still claim.
    const hidden = await pageHidden(db, clip.id);
    if (hidden && !isOwner(clip, req.userId ?? null)) throw noClip();
    const { rows } = await db.query('SELECT * FROM claims WHERE clip_id = $1', [clip.id]);
    await send(req, res, 200, clip, rows[0], hidden);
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
    // for when a bounty is claimed.
    const started = await start(clip, size, await hashIp(req.ip), {
      userId, trimStart: trim.start, trimEnd: trim.end, declaredSourceKey,
      temporary: Boolean(req.user?.isTemporary),
    });
    pipeline.kick();
    await send(req, res, 202, started);
  }));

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
    const keys = await submitters.loader();
    const started = await db.transaction(async (tx) => {
      await lock(tx, 'submissions');
      const now = clock();
      // The account's own key, and those of its ways to sign in, which clips of
      // an account deleted since then carry (auth/submitter.ts).
      const own = fields.userId ? [keys.account(fields.userId)] : [];
      const mine = fields.userId ? [...own, ...await keys.signIns(tx, fields.userId)] : [];
      const { rows: [counts] } = await tx.query(
        `SELECT COUNT(*)::bigint AS total,
                COUNT(*) FILTER (WHERE ip_hash = $2)::bigint AS ip,
                COUNT(*) FILTER (WHERE user_id = $3 OR submitter_keys && $4::text[])::bigint AS account
         FROM clips WHERE status <> 'awaiting_upload' AND created_at > $1`,
        [new Date(now.getTime() - DAY_MS), ipHash, fields.userId, mine],
      );
      const limitReached = (message) => new ApiError(429, 'daily_limit_reached', message);
      if (counts.total >= limits.clipsPerDayTotal) throw limitReached('Clipchain has scored its maximum number of clips for today. Please try again tomorrow.');
      if (counts.ip >= limits.clipsPerIpPerDay) throw limitReached(`You can submit ${limits.clipsPerIpPerDay} clips a day. Please try again tomorrow.`);
      if (fields.userId && counts.account >= limits.clipsPerWalletPerDay) throw limitReached(`An account can submit ${limits.clipsPerWalletPerDay} clips a day. Please try again tomorrow.`);
      // Before signing in (plan 9.9): one clip per browser, and a few per
      // network address a day, so new temporary accounts are not a way round.
      if (fields.temporary) {
        const { rows: [before] } = await tx.query(
          `SELECT COUNT(*) FILTER (WHERE user_id = $1)::bigint AS account,
                  COUNT(*) FILTER (WHERE ip_hash = $2 AND created_at > $3 AND submitted_temporary)::bigint AS ip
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
        `UPDATE clips SET status = 'processing', size_bytes = $2, ip_hash = $3, created_at = $4, delete_after = $5,
           user_id = $6, trim_start = $7, trim_end = $8, consented_at = $4, declared_source_key = $9,
           submitted_temporary = $10, submitter_keys = $11::text[]
         WHERE id = $1 AND status = 'awaiting_upload' RETURNING *`,
        [clip.id, size, ipHash, now, new Date(now.getTime() + limits.retentionDays * DAY_MS),
          fields.userId, fields.trimStart, fields.trimEnd, fields.declaredSourceKey, fields.temporary, own],
      );
      if (!rows.length) throw alreadySubmitted();
      await pipeline.enqueue(clip.id, tx);
      return rows[0];
    });
    // The file is in place, so an upload still listed as open is of no use now.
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
