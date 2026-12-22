const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000; // no upload link works for longer

// A still frame is named after its clip, so it can be found even if the worker
// stopped before recording it.
const stillKeyFor = (clipId) => `stills/${clipId}.jpg`;

// Deletes stored videos and stills once delete_after has passed. Scores,
// receipts and payouts stay. An upload that is never submitted expires after one
// day, and its unfinished multipart upload is aborted.
function createRetention({ db, storage, clock, logger }) {
  return async function runRetention() {
    const now = clock();
    const { rows } = await db.query(
      `SELECT id, storage_key, spare_key, upload_id FROM clips
       WHERE delete_after <= $1 AND storage_deleted_at IS NULL AND status <> 'processing'`,
      [now],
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
      `SELECT id, spare_key FROM clips WHERE spare_key IS NOT NULL AND status <> 'processing' AND created_at <= $1`,
      [new Date(now.getTime() - HOUR_MS)],
    );
    for (const clip of spares) {
      try {
        await storage.delete(clip.spare_key);
        await db.query('UPDATE clips SET spare_key = NULL WHERE id = $1', [clip.id]);
      } catch (err) {
        logger.error(`[retention] could not delete a replaced file of ${clip.id}:`, err.message);
      }
    }

    // IP hashes only serve the 24 hour limits, and challenges live for minutes.
    const yesterday = new Date(now.getTime() - DAY_MS);
    await db.query('UPDATE clips SET ip_hash = NULL WHERE ip_hash IS NOT NULL AND created_at < $1',
      [new Date(now.getTime() - 2 * DAY_MS)]);
    await db.query('DELETE FROM claim_challenges WHERE expires_at < $1', [yesterday]);
    await db.query('DELETE FROM request_limits WHERE resets_at < $1', [now]);
    return deleted;
  };
}

export { createRetention, stillKeyFor, DAY_MS };
