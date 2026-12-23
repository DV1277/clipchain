// Your chain: your own clips, newest first, and renaming and deleting them.
import { Router } from 'express';
import { ApiError, asyncRoute } from '../lib/errors.ts';
import { body, clipId, invalid, oneOf, text } from '../lib/validate.ts';
import { clipView } from '../clips/view.ts';
import { deleteClip } from '../auth/erase.ts';
import { requireUser } from '../auth/session.ts';
import { isClaimable } from '../payout/claims.ts';
import { LAMPORTS_PER_SOL } from '../payout/formula.ts';

const PAGE = 20;
const MAX_PAGE = 50;

// The same rule as isClaimable, less clips already paid or being paid.
const TO_CLAIM = `status = 'scored' AND NOT demo AND watch_blocked_at IS NULL AND sha256 IS NOT NULL AND payout_lamports > 0
  AND NOT EXISTS (SELECT 1 FROM claims c WHERE (c.clip_id = clips.id AND c.status <> 'failed')
    OR (c.clip_id <> clips.id AND c.clip_hash = clips.sha256))`;
const MINE = `user_id = $1 AND deleted_at IS NULL AND status <> 'awaiting_upload'`;

// The cursor is the last clip's time, to the microsecond, and id.
const TIME = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d+)?[+-]\d\d(:\d\d)?$/;
const encodeCursor = (row) => Buffer.from(JSON.stringify([row.cursor_time, row.id])).toString('base64url');
function decodeCursor(value: unknown): [string, string] {
  try {
    const [time, id] = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'));
    if (typeof time === 'string' && TIME.test(time)) return [time, clipId(id)];
  } catch { /* fall through */ }
  throw invalid('cursor is not valid.');
}

export default function chainRoutes(context) {
  const { db, config, limiter } = context;
  const router = Router();
  const writes = limiter('chain', { perHour: 120 });

  function view(row, claim) {
    const clip = clipView(row, claim, config.solana.cluster);
    return { ...clip, payout: { ...clip.payout, eligible: isClaimable(row) }, titleSource: row.title_source ?? null };
  }
  const claimsOf = async (ids: string[]) => new Map((await db.query(
    'SELECT * FROM claims WHERE clip_id = ANY($1::uuid[])', [ids],
  )).rows.map((claim) => [claim.clip_id, claim]));

  router.get('/clips', requireUser, asyncRoute(async (req, res) => {
    const filter = oneOf(req.query.filter ?? 'all', 'filter', ['all', 'to_claim']);
    const limit = req.query.limit === undefined ? PAGE : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE) throw invalid(`limit must be from 1 to ${MAX_PAGE}.`);
    const after = req.query.cursor === undefined ? null : decodeCursor(req.query.cursor);

    const { rows } = await db.query(
      `SELECT clips.*, created_at::text AS cursor_time FROM clips
       WHERE ${MINE} ${filter === 'to_claim' ? `AND ${TO_CLAIM}` : ''}
         ${after ? 'AND (created_at, id) < ($3::timestamptz, $4::uuid)' : ''}
       ORDER BY created_at DESC, id DESC LIMIT $2`,
      [req.userId, limit + 1, ...(after ?? [])],
    );
    const page = rows.slice(0, limit);
    const claims = await claimsOf(page.map((row) => row.id));
    const { rows: [unclaimed] } = await db.query(
      `SELECT COUNT(*)::int AS count, COALESCE(SUM(payout_lamports), 0)::bigint AS lamports
       FROM clips WHERE ${MINE} AND ${TO_CLAIM}`,
      [req.userId],
    );
    res.json({
      clips: page.map((row) => view(row, claims.get(row.id))),
      nextCursor: rows.length > limit ? encodeCursor(page.at(-1)) : null,
      unclaimed: { count: unclaimed.count, lamports: unclaimed.lamports, sol: unclaimed.lamports / LAMPORTS_PER_SOL },
    });
  }));

  const notFound = () => new ApiError(404, 'not_found', 'There is no clip with that id.');

  router.patch('/clips/:id', writes, requireUser, asyncRoute(async (req, res) => {
    const id = clipId(req.params.id);
    const title = text(body(req).title, 'title', { max: 120, required: true });
    const { rows } = await db.query(
      `UPDATE clips SET title = $3, title_source = 'owner' WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL RETURNING *`,
      [id, req.userId, title],
    );
    if (!rows.length) throw notFound();
    res.json({ clip: view(rows[0], (await claimsOf([id])).get(id)) });
  }));

  router.delete('/clips/:id', writes, requireUser, asyncRoute(async (req, res) => {
    if (!await deleteClip(context, req.userId, clipId(req.params.id))) throw notFound();
    res.json({ deleted: true });
  }));

  return router;
}
