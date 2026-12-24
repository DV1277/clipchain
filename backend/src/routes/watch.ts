// Sharing your own clips, the public feed and guessing.
import { Router } from 'express';
import type { ClipShareResponse } from '../../../shared/watch.ts';
import { ApiError, asyncRoute } from '../lib/errors.ts';
import { body, clipId, oneOf } from '../lib/validate.ts';
import { requireAccount, requireUser } from '../auth/session.ts';
import { assertDeletable } from '../watch/preserve.ts';

export default function watchRoutes(context) {
  const { db, config, limiter, sessions, shares, feed } = context;
  const router = Router();
  const shareWrites = limiter('share', { perHour: 30 });

  const open = (flag: 'watchOpen' | 'sharingOpen', code: string, message: string) => (req, res, next) => next(
    config.watch?.[flag] ? undefined : new ApiError(403, code, message));
  const watchOpen = open('watchOpen', 'watch_closed', 'Watch is not open yet.');
  const sharingOpen = open('sharingOpen', 'sharing_closed', 'Sharing to Watch is not open.');

  async function sendShare(req, res, status: number) {
    const id = clipId(req.params.id);
    const { rows: [user] } = await db.query('SELECT handle FROM users WHERE id = $1', [req.userId]);
    const response: ClipShareResponse = { share: await shares.status(id), handle: user?.handle ?? null };
    res.status(status).set('Cache-Control', 'private, no-store').json(response);
  }

  router.get('/shares', requireUser, asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'private, no-store').json({ shares: await shares.mine(req.userId) });
  }));

  router.get('/clips/:id/share', requireUser, asyncRoute(async (req, res) => {
    await shares.ownClip(db, req.userId, clipId(req.params.id));
    await sendShare(req, res, 200);
  }));

  router.post('/clips/:id/share', sharingOpen, shareWrites, requireAccount, asyncRoute(async (req, res) => {
    await shares.ask(req.userId, clipId(req.params.id), body(req));
    await sendShare(req, res, 202);
  }));

  // Taking down works at any time, with sharing open or not.
  router.delete('/clips/:id/share', shareWrites, requireUser, asyncRoute(async (req, res) => {
    const id = clipId(req.params.id);
    await shares.ownClip(db, req.userId, id);
    if (!await shares.takeDown(id, req.userId)) throw new ApiError(404, 'not_found', 'This clip has not been shared.');
    await sendShare(req, res, 200);
  }));

  // Deleting a clip or an account (routes/chain.ts, routes/me.ts) takes its
  // shared copies with it: these run first and pass the request on. What may not
  // be deleted is refused before anything is touched (and again in auth/erase.ts).
  router.delete('/clips/:id', requireUser, asyncRoute(async (req, res, next) => {
    const id = clipId(req.params.id);
    await assertDeletable(db, req.userId, id);
    await shares.eraseFor(req.userId, id);
    next();
  }));
  router.delete('/me', requireUser, asyncRoute(async (req, res, next) => {
    await assertDeletable(db, req.userId, null);
    await shares.eraseFor(req.userId, null);
    next();
  }));

  router.get('/feed', watchOpen, limiter('feed', { perHour: 600 }), asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'private, no-store').json(await feed.page(req.query, req.userId ?? null));
  }));

  router.post('/clips/:id/call', watchOpen, limiter('call', { perHour: 200 }),
    // Checked before a temporary account is made for the caller.
    asyncRoute(async (req, res, next) => {
      res.locals.level = oneOf(body(req).level, 'level', ['rare', 'seen']);
      res.locals.share = await feed.visible(req.params.id);
      next();
    }),
    sessions.ensureUser,
    asyncRoute(async (req, res) => {
      if (res.locals.share.user_id === req.userId) throw new ApiError(409, 'own_clip', 'This one is yours, so there is nothing to guess.');
      res.set('Cache-Control', 'private, no-store').json(await feed.call(res.locals.share, req.userId, res.locals.level));
    }));

  return router;
}
