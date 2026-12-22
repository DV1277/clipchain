// Shared copies on a developer's machine. In production they are served by the
// public bucket, and this route is not used. Only live copies are served.
import { Router } from 'express';
import { ApiError, asyncRoute } from '../lib/errors.ts';
import { VISIBLE } from '../watch/feed.ts';
import { CACHE_CONTROL } from '../storage/public.ts';

const FILE = /^[0-9a-f-]{36}\.(mp4|jpg)$/;

export default function mediaRoutes({ db, config, files }) {
  const router = Router();
  const { publicStore } = files;
  if (publicStore.kind !== 'local') return router;

  router.get('/watch/:file', asyncRoute(async (req, res, next) => {
    const none = () => new ApiError(404, 'not_found', 'There is nothing at this address.');
    // The name is matched whole, so it cannot lead out of the folder.
    const match = FILE.exec(req.params.file);
    if (!match || !config.watch?.watchOpen) throw none();
    const key = `watch/${match[0]}`;
    const { rows } = await db.query(
      `SELECT 1 FROM shares s JOIN clips c ON c.id = s.clip_id
       WHERE (s.video_key = $1 OR s.poster_key = $1) AND ${VISIBLE}`,
      [key],
    );
    if (!rows.length) throw none();
    // The website is on another origin in development.
    res.sendFile(publicStore.pathFor(key), {
      cacheControl: false,
      headers: { 'Cache-Control': CACHE_CONTROL, 'Cross-Origin-Resource-Policy': 'cross-origin' },
    }, (err) => {
      if (err && !res.headersSent) next(none());
    });
  }));

  return router;
}
