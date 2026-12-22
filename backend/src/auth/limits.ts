// Hourly limits counted in the database, so they hold with more than one server.
const HOUR_MS = 60 * 60 * 1000;

// Records one use of `key` and says whether it was within `max` for the last
// hour. A refused use is not recorded.
function takeHit(db, { key, max, now }: { key: string; max: number; now: Date }): Promise<boolean> {
  return db.transaction(async (tx) => {
    // Held to the end of the transaction, so parallel requests are counted one
    // at a time.
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key]);
    await tx.query('DELETE FROM auth_limit_hits WHERE key = $1 AND at <= $2', [key, new Date(now.getTime() - HOUR_MS)]);
    const { rows: [{ n }] } = await tx.query('SELECT COUNT(*)::int AS n FROM auth_limit_hits WHERE key = $1', [key]);
    if (n >= max) return false;
    await tx.query('INSERT INTO auth_limit_hits (key, at) VALUES ($1, $2)', [key, now]);
    return true;
  });
}

// Rows of keys that were never used again. Cheap enough to run on each new nonce.
const clearOldHits = (db, now: Date) => db.query(
  'DELETE FROM auth_limit_hits WHERE at <= $1', [new Date(now.getTime() - HOUR_MS)],
);

export { takeHit, clearOldHits, HOUR_MS };
