const DAY_MS = 24 * 60 * 60 * 1000;

// Deletes stored videos once delete_after has passed. Scores, receipts and
// payouts stay. An upload that is never submitted expires after one day.
function createRetention({ db, storage, clock, logger }) {
  return async function runRetention() {
    const now = clock();
    const { rows } = await db.query(
      `SELECT id, storage_key FROM clips
       WHERE delete_after <= $1 AND storage_deleted_at IS NULL AND status <> 'processing'`,
      [now],
    );
    let deleted = 0;
    for (const clip of rows) {
      try {
        await storage.delete(clip.storage_key);
        await db.query('UPDATE clips SET storage_deleted_at = $2 WHERE id = $1', [clip.id, now]);
        deleted += 1;
      } catch (err) {
        logger.error(`[retention] could not delete the video of ${clip.id}:`, err.message);
      }
    }

    // IP hashes only serve the 24 hour limits, and challenges live for minutes.
    const yesterday = new Date(now.getTime() - DAY_MS);
    await db.query('UPDATE clips SET ip_hash = NULL WHERE ip_hash IS NOT NULL AND created_at < $1',
      [new Date(now.getTime() - 2 * DAY_MS)]);
    await db.query('DELETE FROM claim_challenges WHERE expires_at < $1', [yesterday]);
    return deleted;
  };
}

module.exports = { createRetention, DAY_MS };
