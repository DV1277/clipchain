// The scoring worker: takes clips from the job queue, opens them with ffmpeg,
// asks the AI models and saves the result. It never holds a payout key.
// Run it with SCORING_WORKER=separate on the API, and a shared DATABASE_URL.
import config from './config.ts';
import { openDatabase } from './db/index.ts';
import { migrate } from './db/migrate.ts';
import { getStorage } from './storage/index.ts';
import { createPipeline } from './clips/pipeline.ts';
import { createRetention } from './clips/retention.ts';
import * as fingerprint from './scoring/fingerprint.ts';
import * as scoring from './scoring/index.ts';

const RETENTION_EVERY_MS = 6 * 60 * 60 * 1000;

async function main() {
  if (!config.databaseUrl) {
    throw new Error('The worker needs DATABASE_URL. The embedded database allows only one process, so leave SCORING_WORKER=inline instead.');
  }
  const db = await openDatabase(config);
  await migrate(db);
  const shared = { config, db, storage: getStorage(config), clock: () => new Date(), logger: console };
  const pipeline = createPipeline({ ...shared, analyzer: { ...fingerprint, ...scoring } });
  const runRetention = createRetention(shared);

  const resumed = await pipeline.resume();
  console.log(`[worker] ${db.kind}, ${shared.storage.kind} storage, ${resumed} clip(s) processing`);

  let retaining = false;
  const retention = setInterval(async () => {
    if (retaining) return;
    retaining = true;
    await runRetention().catch((err) => console.error('[retention]', err.message));
    retaining = false;
  }, RETENTION_EVERY_MS);

  // A clip cut off here keeps its lease for at most 90 seconds, then another
  // worker (or this one, restarted) takes it over.
  const stop = async () => {
    clearInterval(retention);
    await pipeline.stop(20_000);
    await db.close().catch(() => {});
    process.exit(0);
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

main().catch((err) => {
  console.error('[worker] could not start:', err.message);
  process.exit(1);
});
