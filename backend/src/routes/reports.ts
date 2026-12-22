// Reporting a clip. No account needed, and always open.
import { Router } from 'express';
import { asyncRoute } from '../lib/errors.ts';
import { body } from '../lib/validate.ts';

export default function reportRoutes({ limiter, reports }) {
  const router = Router();

  // Limited by network address, since there is no account to count.
  router.post('/reports', limiter('report', { perHour: 10 }), asyncRoute(async (req, res) => {
    res.status(201).set('Cache-Control', 'private, no-store').json(await reports.file(body(req)));
  }));

  router.get('/reports/:ticket', limiter('report-status', { perHour: 60 }), asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'private, no-store').json(await reports.status(req.params.ticket));
  }));

  return router;
}
