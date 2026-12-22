// Everything under /api/admin needs role 'admin', which only the command line
// can give (cli/admin.ts). No route here or anywhere sets it.
import path from 'path';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { Router } from 'express';
import { ApiError, asyncRoute } from '../lib/errors.ts';
import { body, clipId, invalid, oneOf } from '../lib/validate.ts';
import { rejectionMessage } from '../clips/review.ts';

const LINK_SECONDS = 5 * 60;
const TYPES = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' };

export default function adminRoutes({ storage, clock, limiter, admin, shares }) {
  const router = Router();
  const admins = Router();
  // Links to videos on local disk. A restart changes it, which ends old links.
  const secret = randomBytes(32);
  const sign = (adminId: string, id: string, key: string, expires: number) => createHmac('sha256', secret)
    .update(JSON.stringify([adminId, id, key, expires])).digest('hex');

  admins.use((req: any, res, next) => {
    if (!req.user) return next(new ApiError(401, 'not_signed_in', 'Please sign in first.'));
    if (req.user.isTemporary || req.user.role !== 'admin') return next(new ApiError(403, 'admin_only', 'Only an admin can do this.'));
    res.set('Cache-Control', 'private, no-store');
    return next();
  });
  admins.use(limiter('admin', { perHour: 2000 }));
  router.use('/admin', admins);

  admins.get('/queues', asyncRoute(async (req, res) => res.json(await admin.queues(req.userId))));
  admins.get('/held', asyncRoute(async (req, res) => res.json({ clips: await admin.held(req.userId) })));
  admins.post('/held/:clipId/preview', (req, res) => res.json({ message: rejectionMessage(body(req).reason) }));
  admins.post('/held/:clipId', asyncRoute(async (req, res) => {
    res.json(await admin.decideHeld(req.userId, req.params.clipId, body(req)));
  }));

  admins.get('/sharing', asyncRoute(async (req, res) => res.json({ requests: await admin.sharing(req.userId) })));
  admins.post('/sharing/:clipId', asyncRoute(async (req, res) => {
    const id = clipId(req.params.clipId);
    const input = body(req);
    const decision = oneOf(input.decision, 'decision', ['approve', 'refuse']);
    res.json(decision === 'approve'
      ? await shares.approve(id, req.userId)
      : await shares.refuse(id, req.userId, input.reason));
  }));

  admins.get('/reports', asyncRoute(async (req, res) => res.json({ reports: await admin.reports(req.userId) })));
  admins.post('/reports/:ticket', asyncRoute(async (req, res) => {
    res.json(await admin.decideReport(req.userId, req.params.ticket, body(req)));
  }));

  // A short-lived link to a private video. Giving one out is the logged view.
  admins.get('/clips/:id/video', asyncRoute(async (req, res) => {
    const id = clipId(req.params.id);
    const { key, source } = await admin.video(id);
    await admin.viewed(req.userId, 'view_video', id, source);
    const link = await storage.presignGet(key);
    if (link.url) return res.json({ url: link.url, expiresInSeconds: link.expiresInSeconds, source });
    // Local disk has no links of its own: a signed one to the route below.
    const expires = clock().getTime() + LINK_SECONDS * 1000;
    const query = new URLSearchParams({ expires: String(expires), signature: sign(req.userId, id, key, expires) });
    return res.json({ url: `/api/admin/clips/${id}/file?${query}`, expiresInSeconds: LINK_SECONDS, source });
  }));

  admins.get('/clips/:id/file', asyncRoute(async (req, res, next) => {
    const id = clipId(req.params.id);
    const { expires, signature } = req.query;
    const { key } = await admin.video(id);
    if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature) || !(Number(expires) > clock().getTime())
      || !timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(sign(req.userId, id, key, Number(expires)), 'hex'))) {
      throw new ApiError(403, 'link_expired', 'This link has expired. Ask for a new one.');
    }
    const link = await storage.presignGet(key);
    if (!link.path) throw invalid('This video has its own link.');
    res.sendFile(link.path, {
      cacheControl: false,
      headers: {
        'Content-Type': TYPES[path.extname(key)], 'Cache-Control': 'private, no-store',
        'Cross-Origin-Resource-Policy': 'same-site',
      },
    }, (err) => {
      if (err && !res.headersSent) next(new ApiError(404, 'not_found', 'The video is not there.'));
    });
  }));

  return router;
}
