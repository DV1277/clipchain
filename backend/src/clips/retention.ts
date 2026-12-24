import { REPORT_DETAILS_YEARS, SHARE_HOLD_DAYS } from '../../../shared/watch.ts';
import { record } from '../watch/audit.ts';
import { createPreservation, heldSql } from '../watch/preserve.ts';
import { stillKeyFor } from './keys.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
// What the owner reads when a request to share ran out of time.
const TIMED_OUT = 'Nobody decided on this request in time, so the video was deleted and the request was closed.';
const HOUR_MS = 60 * 60 * 1000; // no upload link works for longer
const TEMPORARY_DAYS = 7;
const TEMPORARY_BATCH = 500;

// Deletes temporary accounts that are a week old and hold nothing: no clip was
// submitted, or every one has been deleted. An upload that may still be sent in
// counts as a clip. Sessions go with the account (ON DELETE CASCADE).
async function removeTemporaryAccounts(db, now: Date, batch = TEMPORARY_BATCH): Promise<number> {
  let removed = 0;
  for (;;) {
    const count = await db.transaction(async (tx) => {
      const { rows } = await tx.query(
        `SELECT id FROM users u WHERE u.is_temporary AND u.created_at < $1 AND NOT EXISTS (
           SELECT 1 FROM clips c WHERE c.user_id = u.id AND c.deleted_at IS NULL
             AND (c.status <> 'awaiting_upload' OR c.storage_deleted_at IS NULL))
         ORDER BY u.created_at LIMIT $2 FOR UPDATE SKIP LOCKED`,
        [new Date(now.getTime() - TEMPORARY_DAYS * DAY_MS), batch],
      );
      if (!rows.length) return 0;
      const ids = rows.map((row) => row.id);
      // As when an account is deleted: the rows stay, without an owner.
      await tx.query('UPDATE clips SET user_id = NULL WHERE user_id = ANY($1::text[])', [ids]);
      await tx.query('DELETE FROM users WHERE id = ANY($1::text[]) AND is_temporary', [ids]);
      return ids.length;
    });
    removed += count;
    if (count < batch) return removed;
  }
}

// Closes requests to share that are still undecided when the extra days are up,
// as a refusal made by 'system'. A clip that has been live before is left alone:
// it has its own copy and needs no original. One statement, so a person deciding
// at the same moment either wins or finds it already decided.
async function closeTimedOutShares(db, cutoff: Date, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    const { rows } = await tx.query(
      `UPDATE shares s SET state = 'refused', reason = $2, decided_by = 'system', decided_at = $3 FROM clips c
       WHERE c.id = s.clip_id AND s.state = 'asked' AND s.decided_at IS NULL AND s.live_at IS NULL
         AND c.deleted_at IS NULL AND c.delete_after <= $1
       RETURNING s.clip_id`,
      [cutoff, TIMED_OUT, now],
    );
    for (const { clip_id } of rows) await record(tx, { actor: 'system', action: 'share_timed_out', target: clip_id, at: now });
  });
}

// Deletes what people wrote in reports closed long enough ago: contact details
// and free text. What stays is the ticket, the clip's id, the category, the
// dates and the outcome. Child-safety reports being preserved wait until that
// ends. The period was confirmed with the lawyer on 24 Dec 2026.
async function deleteOldReportDetails(db, now: Date): Promise<void> {
  const cutoff = new Date(now);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - REPORT_DETAILS_YEARS);
  await db.transaction(async (tx) => {
    const { rows } = await tx.query(
      `UPDATE reports SET contact = NULL, details = NULL, url = NULL, note = NULL, copyright = NULL,
         cybertip_report = NULL, redacted_at = $2
       WHERE state <> 'open' AND redacted_at IS NULL AND decided_at <= $1
         AND (preserve_until IS NULL OR preserve_until <= $2)
       RETURNING ticket`,
      [cutoff, now],
    );
    for (const { ticket } of rows) await record(tx, { actor: 'system', action: 'report_details_deleted', target: ticket, at: now });
  });
}

// Deletes stored videos and stills once delete_after has passed, except those of
// a clip held for child safety (watch/preserve.ts). A clip still
// waiting to go into Watch is kept up to SHARE_HOLD_DAYS longer. Scores,
// receipts and payouts stay. An upload that is never submitted expires after one
// day, and its unfinished multipart upload is aborted.
function createRetention({ db, storage, clock, logger }) {
  const preservation = createPreservation({ db, storage, clock, logger });
  return async function runRetention() {
    const now = clock();
    // First, so that what must be kept is copied before anything goes. If this
    // fails, the clips it concerns are still left alone below.
    try {
      await preservation.run();
    } catch (err) {
      logger.error('[retention] could not keep or release preserved files:', err.message);
    }
    // A clip due for deletion before this has had all its extra days.
    const cutoff = new Date(now.getTime() - SHARE_HOLD_DAYS * DAY_MS);
    // If this fails, the videos still go on time.
    try {
      await closeTimedOutShares(db, cutoff, now);
    } catch (err) {
      logger.error('[retention] could not close old requests to share:', err.message);
    }
    const { rows } = await db.query(
      `SELECT c.id, c.storage_key, c.spare_key, c.upload_id FROM clips c
       WHERE c.delete_after <= $1 AND c.storage_deleted_at IS NULL AND c.status <> 'processing'
         AND NOT ${heldSql('c.id', '$1')}
         AND NOT (c.deleted_at IS NULL AND c.delete_after > $2 AND EXISTS (
           SELECT 1 FROM shares s WHERE s.clip_id = c.id AND s.state = 'asked' AND s.live_at IS NULL))`,
      [now, cutoff],
    );
    let deleted = 0;
    for (const clip of rows) {
      try {
        if (clip.upload_id) await storage.abortMultipart(clip.storage_key, clip.upload_id);
        await storage.delete(clip.storage_key);
        if (clip.spare_key) await storage.delete(clip.spare_key);
        await storage.delete(stillKeyFor(clip.id));
        await db.query('UPDATE clips SET storage_deleted_at = $2, upload_id = NULL, still_key = NULL, spare_key = NULL WHERE id = $1', [clip.id, now]);
        deleted += 1;
      } catch (err) {
        logger.error(`[retention] could not delete the video of ${clip.id}:`, err.message);
      }
    }

    // The originals of trimmed clips are deleted as soon as they are replaced.
    // Once no upload link can have put one back, delete it again and forget it.
    const { rows: spares } = await db.query(
      `SELECT c.id, c.spare_key FROM clips c WHERE c.spare_key IS NOT NULL AND c.status <> 'processing' AND c.created_at <= $1
         AND NOT ${heldSql('c.id', '$2')}`,
      [new Date(now.getTime() - HOUR_MS), now],
    );
    for (const clip of spares) {
      try {
        await storage.delete(clip.spare_key);
        await db.query('UPDATE clips SET spare_key = NULL WHERE id = $1', [clip.id]);
      } catch (err) {
        logger.error(`[retention] could not delete a replaced file of ${clip.id}:`, err.message);
      }
    }

    // IP and submitter hashes only serve the 24 hour limits, and challenges live for minutes.
    const yesterday = new Date(now.getTime() - DAY_MS);
    await db.query(
      `UPDATE clips c SET ip_hash = NULL, submitter_keys = NULL
       WHERE (c.ip_hash IS NOT NULL OR c.submitter_keys IS NOT NULL) AND c.created_at < $1
         AND NOT ${heldSql('c.id', '$2')}`,
      [new Date(now.getTime() - 2 * DAY_MS), now]);
    await db.query('DELETE FROM claim_challenges WHERE expires_at < $1', [yesterday]);
    await db.query('DELETE FROM request_limits WHERE resets_at < $1', [now]);
    try {
      await deleteOldReportDetails(db, now);
    } catch (err) {
      logger.error('[retention] could not delete old report details:', err.message);
    }
    // After the videos, so abandoned uploads are already marked as gone.
    try {
      await removeTemporaryAccounts(db, now);
    } catch (err) {
      logger.error('[retention] could not delete old temporary accounts:', err.message);
    }
    return deleted;
  };
}

export { createRetention, removeTemporaryAccounts, DAY_MS };
