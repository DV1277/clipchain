// Deleting clips and accounts. The video, title and result go. The row stays
// with the file's fingerprints and any claim, so the same file cannot be paid
// twice.
import { DAY_MS } from '../clips/retention.ts';
import { assertDeletable } from '../watch/preserve.ts';

const PARTIAL_UPLOAD_MS = 15 * 60 * 1000; // upload links last 10 minutes

// Clears the clips' content inside `tx` and returns them for removeFiles.
// `clipId` null means all of the user's clips.
async function eraseRows(tx, userId: string, clipId: string | null, now: Date) {
  const { rows } = await tx.query(
    `SELECT * FROM clips WHERE user_id = $1 AND deleted_at IS NULL AND ($2::uuid IS NULL OR id = $2::uuid) FOR UPDATE`,
    [userId, clipId],
  );
  // After the clips are locked, so a report filed meanwhile is seen.
  await assertDeletable(tx, userId, clipId);
  for (const clip of rows) {
    // A clip the models could not settle keeps blocking copies, without staying
    // in the review queue. One still being scored is stopped: the pipeline only
    // writes to clips that are 'processing'. An upload link may still be live,
    // so an unfinished upload is swept again later.
    await tx.query(
      `UPDATE clips SET
         status = CASE
           WHEN status IN ('processing', 'awaiting_upload') THEN 'error'
           WHEN status = 'needs_review' AND COALESCE(receipt->>'agreement', 'single') = 'single' THEN 'error'
           WHEN status = 'needs_review' THEN 'rejected'
           ELSE status END,
         deleted_at = $2, delete_after = $3, title = NULL, title_source = NULL, category = NULL, location = NULL,
         receipt = NULL, score_x10 = NULL, payout_lamports = 0, payout_reason = NULL, message = NULL, wallet_address = NULL
       WHERE id = $1`,
      [clip.id, now, clip.status === 'awaiting_upload' ? new Date(now.getTime() + PARTIAL_UPLOAD_MS) : now],
    );
    for (const table of ['feedback', 'claim_challenges', 'handoffs']) {
      await tx.query(`DELETE FROM ${table} WHERE clip_id = $1`, [clip.id]);
    }
  }
  return rows;
}

// A file that cannot be deleted now is picked up by the retention job, which
// takes every clip past delete_after that has no storage_deleted_at.
async function removeFiles({ db, storage, logger, clock }, clips) {
  for (const clip of clips) {
    try {
      // still_key arrives with the upload migration.
      for (const key of [clip.storage_key, clip.still_key]) if (key) await storage.delete(key);
      if (clip.status !== 'awaiting_upload') {
        await db.query('UPDATE clips SET storage_deleted_at = COALESCE(storage_deleted_at, $2) WHERE id = $1', [clip.id, clock()]);
      }
    } catch (err) {
      logger.error(`[erase] could not delete the files of ${clip.id}:`, err.message);
    }
  }
}

async function deleteClip(context, userId: string, clipId: string): Promise<boolean> {
  const clips = await context.db.transaction((tx) => eraseRows(tx, userId, clipId, context.clock()));
  await removeFiles(context, clips);
  return clips.length > 0;
}

async function deleteAccount(context, userId: string) {
  const keys = await context.submitters.loader();
  const clips = await context.db.transaction(async (tx) => {
    // The account first, then its clips: the same order as joining accounts.
    await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const erased = await eraseRows(tx, userId, null, context.clock());
    // Signing in again the same way must not start the daily limit afresh
    // (auth/submitter.ts). Only clips that still count towards it.
    await tx.query(
      `UPDATE clips SET submitter_keys = COALESCE(submitter_keys, '{}') || $2::text[]
       WHERE user_id = $1 AND status <> 'awaiting_upload' AND created_at > $3`,
      [userId, await keys.signIns(tx, userId), new Date(context.clock().getTime() - DAY_MS)],
    );
    await tx.query('UPDATE clips SET user_id = NULL WHERE user_id = $1', [userId]);
    // Sessions, sign-ins, passkeys, wallets and handoffs go with it.
    await tx.query('DELETE FROM users WHERE id = $1', [userId]);
    return erased;
  });
  await removeFiles(context, clips);
}

export { deleteClip, deleteAccount };
