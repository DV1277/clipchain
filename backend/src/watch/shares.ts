// Sharing a clip to Watch: asking, taking down, hiding while a report is open,
// and a person's approval or refusal. The copy itself is made by watch/copies.ts.
import { randomUUID } from 'crypto';
import type { ShareRequest, ShareStatus } from '../../../shared/watch.ts';
import { ApiError } from '../lib/errors.ts';
import { invalid, text } from '../lib/validate.ts';
import { HANDLE } from '../routes/me.ts';
import { record } from './audit.ts';
import { inEvalSet } from './manifest.ts';
import { lockClip } from './lock.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const CONFIRMATIONS = ['peopleAgreed', 'noPrivatePlaces', 'publicUntilTakenDown'] as const;

const iso = (value) => (value ? new Date(value).toISOString() : null);

const notFound = () => new ApiError(404, 'not_found', 'There is no clip with that id.');
const alreadyDecided = () => new ApiError(409, 'already_decided', 'This has already been decided.');
const underReview = () => new ApiError(409, 'under_review', 'A report about this clip is being checked.');
const notShareable = (why: string) => new ApiError(409, 'not_shareable', why);
const videoGone = () => new ApiError(409, 'video_gone', 'The video of this clip has been deleted.');

// `share` joined with its clip's watch_hidden_at.
function shareStatus(share): ShareStatus {
  return {
    clipId: share.clip_id,
    state: share.state,
    approved: share.state === 'asked' && Boolean(share.decided_at),
    underReview: Boolean(share.watch_hidden_at),
    title: share.title,
    place: share.place,
    reason: share.state === 'refused' ? share.reason : null,
    timedOut: share.state === 'refused' && share.decided_by === 'system',
    requestedAt: iso(share.requested_at),
    liveAt: share.state === 'live' ? iso(share.live_at) : null,
    watchId: share.public_id,
  };
}

function readRequest(input): { title: string; place: string | null; handle: string | null } {
  const request = input as Partial<ShareRequest>;
  const title = text(request.title, 'title', { max: 120, required: true });
  const place = text(request.place, 'place', { max: 80 });
  if (!CONFIRMATIONS.every((name) => request.confirmations?.[name] === true)) {
    throw new ApiError(400, 'confirm_required', 'All three boxes have to be ticked.');
  }
  return { title, place, handle: typeof request.handle === 'string' && request.handle ? request.handle : null };
}

function createShares({ db, storage, files, pipeline, config, clock }) {
  const STATUS = `SELECT s.*, c.watch_hidden_at FROM shares s JOIN clips c ON c.id = s.clip_id`;

  async function status(clipId: string, conn = db): Promise<ShareStatus | null> {
    const { rows: [row] } = await conn.query(`${STATUS} WHERE s.clip_id = $1`, [clipId]);
    return row ? shareStatus(row) : null;
  }

  // Someone else's clip looks like one that is not there.
  async function ownClip(conn, userId: string, clipId: string, lockRow = '') {
    const { rows: [clip] } = await conn.query(
      `SELECT * FROM clips WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL ${lockRow}`, [clipId, userId]);
    if (!clip) throw notFound();
    return clip;
  }

  function checkShareable(clip) {
    if (clip.status !== 'scored' || clip.demo || clip.is_example) throw notShareable('Only your scored clips can be put in Watch.');
    if (clip.watch_blocked_at) throw notShareable('This clip was taken down and cannot be shared again.');
    if (clip.watch_hidden_at) throw underReview();
    if (inEvalSet({ sha256: clip.sha256 })) throw notShareable('This clip is part of the scoring test set, so it cannot be in Watch.');
    if (clip.storage_deleted_at) throw videoGone();
  }

  async function ask(userId: string, clipId: string, input): Promise<void> {
    const { title, place, handle } = readRequest(input);
    const clip = await ownClip(db, userId, clipId);
    checkShareable(clip);
    if (!await storage.head(clip.storage_key)) throw videoGone();

    try {
      await db.transaction(async (tx) => {
        // One request of an account at a time, so the daily limit holds.
        await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`share:${userId}`]);
        const locked = await ownClip(tx, userId, clipId, 'FOR UPDATE');
        checkShareable(locked);
        const { rows: [share] } = await tx.query('SELECT state FROM shares WHERE clip_id = $1 FOR UPDATE', [clipId]);
        if (share && ['asked', 'live'].includes(share.state)) {
          throw new ApiError(409, 'already_shared', 'This clip is already in Watch or waiting to be checked.');
        }
        const now = clock();
        const { rows: [{ n }] } = await tx.query(
          `SELECT COUNT(*)::int AS n FROM audit_log WHERE actor = $1 AND action = 'share_asked' AND at > $2`,
          [userId, new Date(now.getTime() - DAY_MS)],
        );
        const max = config.watch.sharesPerDay;
        if (n >= max) throw new ApiError(429, 'daily_limit_reached', `You can ask to share ${max} clips a day. Please try again tomorrow.`);

        const { rows: [user] } = await tx.query('SELECT handle FROM users WHERE id = $1 FOR UPDATE', [userId]);
        if (!user.handle) {
          if (!handle) throw new ApiError(400, 'handle_required', 'Choose a handle first. It is the name Watch shows.');
          if (!HANDLE.test(handle)) throw new ApiError(400, 'handle_invalid', 'A handle is 3 to 20 characters: a to z, 0 to 9 and _.');
          await tx.query('UPDATE users SET handle = $2, updated_at = $3 WHERE id = $1', [userId, handle, now]);
        }
        await tx.query(
          `INSERT INTO shares (clip_id, public_id, state, title, place, requested_by, requested_at)
           VALUES ($1, $2, 'asked', $3, $4, $5, $6)
           ON CONFLICT (clip_id) DO UPDATE SET state = 'asked', title = excluded.title, place = excluded.place,
             requested_by = excluded.requested_by, requested_at = excluded.requested_at,
             decided_by = NULL, decided_at = NULL, reason = NULL, copy_error = NULL, live_at = NULL`,
          [clipId, randomUUID(), title, place, userId, now],
        );
        await record(tx, { actor: userId, action: 'share_asked', target: clipId, at: now });
      });
    } catch (err) {
      if (err.code === '23505') throw new ApiError(409, 'handle_taken', 'That handle is taken.');
      throw err;
    }
  }

  // Ends a share and deletes its copies. False when there was none.
  async function takeDown(clipId: string, actor: string, action = 'share_taken_down'): Promise<boolean> {
    const found = await db.transaction(async (tx) => {
      const { rows: [share] } = await tx.query('SELECT state FROM shares WHERE clip_id = $1 FOR UPDATE', [clipId]);
      if (!share) return false;
      if (share.state !== 'taken_down') {
        await tx.query(`UPDATE shares SET state = 'taken_down' WHERE clip_id = $1`, [clipId]);
        await record(tx, { actor, action, target: clipId, at: clock() });
      }
      return true;
    });
    // Asked again, this retries a delete that failed.
    if (found) await files.removeAll(clipId);
    return found;
  }

  // Before a clip or an account is deleted: the public copy and the owner's
  // words go with it. `clipId` null means all of the person's clips.
  async function eraseFor(userId: string, clipId: string | null): Promise<void> {
    const { rows } = await db.query(
      `SELECT s.clip_id FROM shares s JOIN clips c ON c.id = s.clip_id
       WHERE c.user_id = $1 AND ($2::uuid IS NULL OR c.id = $2::uuid)`,
      [userId, clipId],
    );
    for (const { clip_id } of rows) {
      await takeDown(clip_id, userId, 'share_deleted_with_clip');
      await db.query('UPDATE shares SET title = NULL, place = NULL WHERE clip_id = $1', [clip_id]);
    }
  }

  // Out of Watch at once, pending a person. An approval is kept, so keeping the
  // clip brings it back. Call inside the transaction that saves the report, then
  // delete the public copy with files.removePublic.
  async function hide(tx, clipId: string, actor: string): Promise<void> {
    // The clip row first, then the share: the order everything here takes them.
    await lockClip(tx, clipId);
    await tx.query('SELECT 1 FROM shares WHERE clip_id = $1 FOR UPDATE', [clipId]);
    const now = clock();
    await tx.query('UPDATE clips SET watch_hidden_at = COALESCE(watch_hidden_at, $2) WHERE id = $1', [clipId, now]);
    await tx.query(`UPDATE shares SET state = 'asked' WHERE clip_id = $1 AND state = 'live'`, [clipId]);
    await record(tx, { actor, action: 'report_hid_clip', target: clipId, at: now });
  }

  const lockForDecision = async (tx, clipId: string) => {
    await lockClip(tx, clipId);
    const { rows: [share] } = await tx.query(
      `SELECT s.*, c.watch_hidden_at, c.watch_blocked_at, c.status, c.deleted_at, c.storage_deleted_at, c.storage_key
       FROM shares s JOIN clips c ON c.id = s.clip_id WHERE s.clip_id = $1 FOR UPDATE OF s`,
      [clipId],
    );
    if (!share) throw new ApiError(404, 'not_found', 'Nobody has asked to share this clip.');
    if (share.state !== 'asked') throw alreadyDecided();
    return share;
  };

  async function approve(clipId: string, adminId: string): Promise<ShareStatus> {
    await db.transaction(async (tx) => {
      const share = await lockForDecision(tx, clipId);
      if (share.decided_at) throw alreadyDecided();
      if (share.watch_hidden_at) throw underReview();
      if (share.watch_blocked_at || share.deleted_at || share.status !== 'scored') throw notShareable('This clip can no longer be shared.');
      // The copy is made from the original, unless an earlier one left a master.
      if (share.storage_deleted_at && !share.video_key) throw videoGone();
      await tx.query('UPDATE shares SET decided_by = $2, decided_at = $3, copy_error = NULL WHERE clip_id = $1', [clipId, adminId, clock()]);
      await record(tx, { actor: adminId, action: 'share_approved', target: clipId, at: clock() });
      await pipeline.enqueue(clipId, tx, 'copy');
    });
    pipeline.kick();
    return status(clipId);
  }

  async function refuse(clipId: string, adminId: string, reason: unknown): Promise<ShareStatus> {
    const why = text(reason, 'The reason', { max: 300, required: true });
    await db.transaction(async (tx) => {
      await lockForDecision(tx, clipId);
      await tx.query(`UPDATE shares SET state = 'refused', reason = $2, decided_by = $3, decided_at = $4 WHERE clip_id = $1`,
        [clipId, why, adminId, clock()]);
      await record(tx, { actor: adminId, action: 'share_refused', target: clipId, at: clock(), detail: why });
    });
    await files.removeAll(clipId);
    return status(clipId);
  }

  async function mine(userId: string): Promise<ShareStatus[]> {
    const { rows } = await db.query(
      `${STATUS} WHERE c.user_id = $1 AND c.deleted_at IS NULL ORDER BY s.requested_at DESC`, [userId]);
    return rows.map(shareStatus);
  }

  return { status, mine, ownClip, ask, takeDown, eraseFor, hide, approve, refuse };
}

export { createShares, shareStatus };
