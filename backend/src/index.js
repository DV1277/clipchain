const config = require('./config');
const { openDatabase } = require('./db');
const { migrate } = require('./db/migrate');
const { getStorage } = require('./storage');
const { getPayoutDriver } = require('./payout');
const { createApp } = require('./app');

const RETENTION_EVERY_MS = 6 * 60 * 60 * 1000;
const SETTLE_EVERY_MS = 30 * 1000;

// Starts the job now and repeats it. A slow run is never overlapped.
function repeat(name, job, everyMs) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await job();
    } catch (err) {
      console.error(`[${name}]`, err.message);
    } finally {
      running = false;
    }
  };
  tick();
  return setInterval(tick, everyMs);
}

async function main() {
  const db = await openDatabase(config);
  await migrate(db);
  const storage = getStorage(config);
  const payoutDriver = getPayoutDriver(config);
  const analyzer = { ...require('./scoring/fingerprint'), ...require('./scoring') };
  const app = createApp({ config, db, storage, payoutDriver, analyzer });
  const { pipeline, claims, runRetention } = app.locals.services;

  if (config.env === 'production') {
    if (storage.kind === 'local') console.warn('[server] S3_BUCKET is not set: videos are on local disk and will not survive a redeploy.');
    if (db.kind === 'pglite') console.warn('[server] DATABASE_URL is not set: data is on local disk and will not survive a redeploy.');
  }
  if (!payoutDriver.address()) console.warn('[server] no payout key is configured: claims will be refused.');

  const server = app.listen(config.port, () => {
    console.log(`[server] port ${config.port}, ${config.solana.cluster}, ${payoutDriver.mode} payouts, ${db.kind}, ${storage.kind} storage`);
  });

  const resumed = await pipeline.resume();
  if (resumed) console.log(`[server] resumed ${resumed} unfinished clip(s)`);
  const timers = [
    repeat('claims', claims.settlePending, SETTLE_EVERY_MS),
    repeat('retention', runRetention, RETENTION_EVERY_MS),
  ];

  // Unfinished clips stay in `processing` and pending claims keep their
  // signature, so the next start picks both up.
  const stop = () => {
    timers.forEach(clearInterval);
    setTimeout(() => process.exit(0), 10_000).unref();
    server.close(async () => {
      await db.close().catch(() => {});
      process.exit(0);
    });
    server.closeIdleConnections();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

main().catch((err) => {
  console.error('[server] could not start:', err.message);
  process.exit(1);
});
