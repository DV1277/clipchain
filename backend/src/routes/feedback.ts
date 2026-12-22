import { Router } from 'express';
import { randomUUID } from 'crypto';
import { ApiError, asyncRoute } from '../lib/errors.ts';
import { body, clipId, oneOf, text } from '../lib/validate.ts';

export default function feedbackRoutes({ db, clock, limiter }) {
  const router = Router();

  router.post('/feedback', limiter('feedback', { perHour: 20 }), asyncRoute(async (req, res) => {
    const input = body(req);
    const { rows } = await db.query(
      `INSERT INTO feedback (id, clip_id, score_felt_right, reason_clear, comment, created_at)
       SELECT $1::uuid, id, $3::text, $4::text, $5::text, $6::timestamptz FROM clips WHERE id = $2 RETURNING id`,
      [randomUUID(), clipId(input.clipId),
        oneOf(input.scoreFeltRight, 'scoreFeltRight', ['too_low', 'about_right', 'too_high', 'yes', 'no', 'unsure']),
        // Only the old result page asked this.
        input.reasonClear == null ? null : oneOf(input.reasonClear, 'reasonClear', ['yes', 'partly', 'no']),
        text(input.comment, 'comment', { max: 1000 }), clock()],
    );
    if (!rows.length) throw new ApiError(404, 'not_found', 'There is no clip with that id.');
    res.status(201).json({ ok: true });
  }));

  return router;
};
