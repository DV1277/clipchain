const { Router } = require('express');
const { randomUUID } = require('crypto');
const { ApiError, asyncRoute } = require('../lib/errors');
const { body, clipId, oneOf, text } = require('../lib/validate');

module.exports = function feedbackRoutes({ db, clock, limiter }) {
  const router = Router();

  router.post('/feedback', limiter('feedback', { perHour: 20 }), asyncRoute(async (req, res) => {
    const input = body(req);
    const { rows } = await db.query(
      `INSERT INTO feedback (id, clip_id, score_felt_right, reason_clear, comment, created_at)
       SELECT $1::uuid, id, $3::text, $4::text, $5::text, $6::timestamptz FROM clips WHERE id = $2 RETURNING id`,
      [randomUUID(), clipId(input.clipId),
        oneOf(input.scoreFeltRight, 'scoreFeltRight', ['yes', 'no', 'unsure']),
        oneOf(input.reasonClear, 'reasonClear', ['yes', 'partly', 'no']),
        text(input.comment, 'comment', { max: 1000 }), clock()],
    );
    if (!rows.length) throw new ApiError(404, 'not_found', 'There is no clip with that id.');
    res.status(201).json({ ok: true });
  }));

  return router;
};
