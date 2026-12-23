// What an admin sees and decides. Held clips follow the same rules as the
// command line (clips/review.ts). Every decision and every view of a list or a
// video goes in the audit log. The queue counts do not: the admin screen asks
// for them every two minutes, which would bury the rest.
import type {
  AdminQueues, AdminReport, HeldClip, ReportStatus, SharingRequest,
} from '../../../shared/watch.ts';
import { URGENT_REASONS } from '../../../shared/watch.ts';
import { ApiError } from '../lib/errors.ts';
import { invalid, oneOf, text } from '../lib/validate.ts';
import { createReview } from '../clips/review.ts';
import { similarity, NEAR_DUPLICATE_THRESHOLD } from '../scoring/fingerprint.ts';
import { record } from './audit.ts';
import { shareStatus } from './shares.ts';
import { lockClip } from './lock.ts';
import { TICKET, reportStatus } from './reports.ts';

const URGENT = [...URGENT_REASONS];
const iso = (value) => (value ? new Date(value).toISOString() : null);

function createAdmin({ db, storage, config, analyzer, files, shares, pipeline, clock }) {
  const matcher = {
    similarity: analyzer.similarity ?? similarity,
    threshold: analyzer.NEAR_DUPLICATE_THRESHOLD ?? NEAR_DUPLICATE_THRESHOLD,
  };
  const review = createReview({ db, storage, config, matcher, clock });
  const viewed = (adminId: string, action: string, target: string, detail: string = null) =>
    record(db, { actor: adminId, action, target, at: clock(), detail });

  async function queues(): Promise<AdminQueues> {
    const { rows: [row] } = await db.query(
      `SELECT
         (SELECT COUNT(*) FROM clips WHERE status = 'needs_review' AND NOT demo AND deleted_at IS NULL)::int AS held,
         (SELECT COUNT(*) FROM shares s JOIN clips c ON c.id = s.clip_id
           WHERE s.state = 'asked' AND s.decided_at IS NULL AND c.deleted_at IS NULL)::int AS sharing,
         (SELECT COUNT(*) FROM reports WHERE state = 'open')::int AS reports,
         (SELECT COUNT(*) FROM reports WHERE state = 'open' AND reason = ANY($1::text[]))::int AS urgent,
         (SELECT MIN(due_at) FROM reports WHERE state = 'open' AND reason = ANY($1::text[])) AS urgent_due`,
      [URGENT],
    );
    return { held: row.held, sharing: row.sharing, reports: row.reports, urgentReports: row.urgent, urgentDueAt: iso(row.urgent_due) };
  }

  async function held(adminId: string): Promise<HeldClip[]> {
    const clips = (await review.list()).filter((clip) => !clip.deleted_at);
    await viewed(adminId, 'view_held', 'held');
    return clips.map((clip) => ({
      clipId: clip.id,
      createdAt: iso(clip.created_at),
      title: clip.title,
      category: clip.category,
      message: clip.message,
      isExample: clip.is_example,
      receipt: clip.receipt,
      videoAvailable: !clip.storage_deleted_at,
    }));
  }

  async function decideHeld(adminId: string, id: string, input) {
    const decision = oneOf(input.decision, 'decision', ['approve', 'reject']);
    const clip = decision === 'approve'
      ? await review.approve(id, input.score, adminId)
      : await review.reject(id, input.reason, adminId);
    // An example waits for its score before its copy can be made.
    if (clip.status === 'scored') {
      const { rows } = await db.query(`SELECT 1 FROM shares WHERE clip_id = $1 AND state = 'asked' AND decided_at IS NOT NULL`, [clip.id]);
      if (rows.length) await pipeline.enqueue(clip.id, db, 'copy');
    }
    return { clipId: clip.id, status: clip.status, score: clip.score_x10 === null ? null : clip.score_x10 / 10, message: clip.message };
  }

  async function sharing(adminId: string): Promise<SharingRequest[]> {
    const { rows } = await db.query(
      `SELECT s.*, c.watch_hidden_at, c.score_x10, c.category, c.receipt, c.storage_deleted_at, c.delete_after, u.handle
       FROM shares s JOIN clips c ON c.id = s.clip_id LEFT JOIN users u ON u.id = c.user_id
       WHERE s.state = 'asked' AND s.decided_at IS NULL AND c.deleted_at IS NULL
       ORDER BY s.requested_at`,
    );
    await viewed(adminId, 'view_sharing', 'sharing');
    return rows.map((row) => ({
      clipId: row.clip_id,
      title: row.title,
      place: row.place,
      handle: row.handle ?? null,
      requestedAt: iso(row.requested_at),
      score: row.score_x10 === null ? null : row.score_x10 / 10,
      category: row.category,
      receipt: row.receipt,
      underReview: Boolean(row.watch_hidden_at),
      copyError: row.copy_error,
      videoAvailable: !row.storage_deleted_at || Boolean(row.video_key),
      videoDeletedAfter: row.video_key ? null : iso(row.delete_after),
    }));
  }

  async function reports(adminId: string): Promise<AdminReport[]> {
    const { rows } = await db.query(
      `SELECT * FROM reports WHERE state = 'open'
       ORDER BY CASE reason WHEN 'intimate_image' THEN 0 WHEN 'child_safety' THEN 1 ELSE 2 END, due_at`,
    );
    const { rows: shared } = await db.query(
      `SELECT s.*, c.watch_hidden_at FROM shares s JOIN clips c ON c.id = s.clip_id WHERE s.clip_id = ANY($1::uuid[])`,
      [rows.map((row) => row.clip_id).filter(Boolean)],
    );
    const now = clock().getTime();
    await viewed(adminId, 'view_reports', 'reports');
    return rows.map((row) => {
      const share = shared.find((s) => s.clip_id === row.clip_id);
      return {
        ...reportStatus(row),
        clipId: row.clip_id,
        url: row.url,
        details: row.details,
        contact: row.contact,
        secondsLeft: Math.floor((new Date(row.due_at).getTime() - now) / 1000),
        share: share ? shareStatus(share) : null,
      };
    });
  }

  // take_down: the clip leaves Watch for good, with every open report about it.
  // keep and close: this report is finished, and a hidden clip comes back once
  // no urgent report about it is open.
  async function decideReport(adminId: string, ticket: string, input): Promise<ReportStatus> {
    const action = oneOf(input.action, 'action', ['take_down', 'keep', 'close']);
    const note = text(input.note, 'note', { max: 500, required: action === 'keep' });
    const given = String(ticket).toUpperCase();
    if (!TICKET.test(given)) throw invalid('That is not a ticket number.');

    const done = await db.transaction(async (tx) => {
      const { rows: [report] } = await tx.query('SELECT * FROM reports WHERE ticket = $1 FOR UPDATE', [given]);
      if (!report) throw new ApiError(404, 'not_found', 'There is no report with that ticket number.');
      if (report.state !== 'open') throw new ApiError(409, 'already_decided', 'This report has already been decided.');
      if (action === 'take_down' && !report.clip_id) {
        throw new ApiError(409, 'no_clip', 'This report matched no clip. Report the clip by its link, then take it down.');
      }
      const now = clock();
      const state = { take_down: 'taken_down', keep: 'kept', close: 'closed' }[action];
      await tx.query(
        `UPDATE reports SET state = $2, note = $3, decided_by = $4, decided_at = $5
         WHERE ticket = $1 OR ($6::uuid IS NOT NULL AND clip_id = $6::uuid AND state = 'open')`,
        [given, state, note, adminId, now, action === 'take_down' ? report.clip_id : null],
      );
      await record(tx, { actor: adminId, action: `report_${action}`, target: given, at: now, detail: note });

      let restore = false;
      if (report.clip_id && action === 'take_down') {
        await tx.query(
          `UPDATE clips SET watch_blocked_at = COALESCE(watch_blocked_at, $2), watch_hidden_at = COALESCE(watch_hidden_at, $2) WHERE id = $1`,
          [report.clip_id, now]);
      } else if (report.clip_id) {
        // Locked first, so the subquery below starts after any urgent report
        // that is hiding this clip has committed, and sees it (see lockClip).
        await lockClip(tx, report.clip_id);
        const { rows } = await tx.query(
          `UPDATE clips SET watch_hidden_at = NULL
           WHERE id = $1 AND watch_hidden_at IS NOT NULL AND watch_blocked_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.clip_id = $1 AND r.state = 'open' AND r.reason = ANY($2::text[]))
           RETURNING id`,
          [report.clip_id, URGENT]);
        restore = rows.length > 0;
      }
      const { rows: [saved] } = await tx.query('SELECT * FROM reports WHERE ticket = $1', [given]);
      return { saved, restore };
    });

    const { clip_id: clip } = done.saved;
    if (clip && action === 'take_down') await shares.takeDown(clip, adminId);
    if (done.restore) {
      const { rows } = await db.query(`SELECT 1 FROM shares WHERE clip_id = $1 AND state = 'asked' AND decided_at IS NOT NULL`, [clip]);
      if (rows.length) await pipeline.enqueue(clip, db, 'copy');
    }
    return reportStatus(done.saved);
  }

  // The video of a clip that is waiting on a person, and no other: an admin has
  // no business with the rest. The original while it exists, else the copy.
  async function video(clipId: string): Promise<{ key: string; source: 'original' | 'shared_copy' }> {
    const { rows: [clip] } = await db.query(
      `SELECT c.storage_key, c.storage_deleted_at, c.deleted_at, s.video_key,
         (c.status = 'needs_review' AND NOT c.demo)
           OR s.state IN ('asked', 'live')
           OR EXISTS (SELECT 1 FROM reports r WHERE r.clip_id = c.id AND r.state = 'open') AS queued
       FROM clips c LEFT JOIN shares s ON s.clip_id = c.id WHERE c.id = $1`,
      [clipId],
    );
    if (!clip || clip.deleted_at) throw new ApiError(404, 'not_found', 'There is no clip with that id.');
    if (!clip.queued) throw new ApiError(403, 'not_in_a_queue', 'This clip is not waiting for a decision.');
    if (!clip.storage_deleted_at && await storage.head(clip.storage_key)) return { key: clip.storage_key, source: 'original' };
    if (clip.video_key && await storage.head(clip.video_key)) return { key: clip.video_key, source: 'shared_copy' };
    throw new ApiError(409, 'video_gone', 'The video of this clip has been deleted.');
  }

  return { queues, held, decideHeld, sharing, reports, decideReport, video, viewed };
}

export { createAdmin };
