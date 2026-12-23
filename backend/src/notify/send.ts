// Sends what is waiting in the outbox. Runs in the process that runs the
// pipeline. Switched off when no VAPID keys are set.
import webpush from 'web-push';
import { messageFor } from './messages.ts';
import { isPushEndpoint } from './subscription.ts';
import type { Kind } from './outbox.ts';

const POLL_MS = 3000;
const BATCH = 20;
const LEASE_MS = 60 * 1000; // also how long a failed send waits before another try
const MAX_ATTEMPTS = 3;
const TOO_OLD_MS = 24 * 60 * 60 * 1000; // yesterday's news is not sent
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const SEND_TIMEOUT_MS = 10 * 1000;

const SWITCH: Record<Kind, string> = { score_ready: 'score_ready', decided: 'decided', bounty_sent: 'bounty_sent' };

// How many bounties wait to be claimed, for the number on the app's icon. The
// same rule as TO_CLAIM in routes/chain.ts.
const UNCLAIMED = `SELECT COUNT(*)::int AS n FROM clips
  WHERE user_id = $1 AND deleted_at IS NULL AND status = 'scored' AND NOT demo AND watch_blocked_at IS NULL AND sha256 IS NOT NULL AND payout_lamports > 0
    AND NOT EXISTS (SELECT 1 FROM claims c WHERE (c.clip_id = clips.id AND c.status <> 'failed')
      OR (c.clip_id <> clips.id AND c.clip_hash = clips.sha256))`;

// `send` has web-push's sendNotification shape. Tests stand in for it.
function createNotifier({ db, config, clock = () => new Date(), logger = console, send = webpush.sendNotification.bind(webpush), pollMs = POLL_MS }) {
  const keys = config.push;
  const enabled = Boolean(keys);
  let timer = null;
  let running: Promise<number> | null = null;

  async function takeBatch() {
    const now = clock();
    const { rows } = await db.query(
      `UPDATE notification_outbox SET attempts = attempts + 1, locked_until = $2
       WHERE id IN (
         SELECT id FROM notification_outbox WHERE done_at IS NULL AND (locked_until IS NULL OR locked_until <= $1)
         ORDER BY id LIMIT ${BATCH} FOR UPDATE SKIP LOCKED
       ) RETURNING *`,
      [now, new Date(now.getTime() + LEASE_MS)],
    );
    return rows.sort((a, b) => a.id - b.id);
  }

  const done = (id) => db.query('UPDATE notification_outbox SET done_at = $2, locked_until = NULL WHERE id = $1', [id, clock()]);

  // True when it is worth another try later: nothing arrived anywhere, and not
  // because the browsers are gone.
  async function deliver(row): Promise<boolean> {
    if (clock().getTime() - new Date(row.created_at).getTime() > TOO_OLD_MS) return false;
    const { rows: [clip] } = await db.query('SELECT * FROM clips WHERE id = $1', [row.clip_id]);
    if (!clip || clip.deleted_at || !clip.user_id) return false;
    const { rows: [settings] } = await db.query('SELECT * FROM push_settings WHERE user_id = $1', [clip.user_id]);
    if (settings && !settings[SWITCH[row.kind as Kind]]) return false;
    const { rows: subscriptions } = await db.query('SELECT * FROM push_subscriptions WHERE user_id = $1', [clip.user_id]);
    if (!subscriptions.length) return false;
    const { rows: [claim] } = await db.query('SELECT * FROM claims WHERE clip_id = $1', [clip.id]);
    const message = messageFor(row.kind, clip, claim);
    if (!message) return false;
    const { rows: [{ n }] } = await db.query(UNCLAIMED, [clip.user_id]);
    const payload = JSON.stringify({ ...message, url: `/clip/${clip.id}`, badge: n, tag: `${clip.id}:${row.kind}` });

    let delivered = 0;
    let failed = 0;
    await Promise.all(subscriptions.map(async (s) => {
      // Never sent to an address the rule of today refuses.
      if (!isPushEndpoint(s.endpoint)) {
        await db.query('DELETE FROM push_subscriptions WHERE id = $1', [s.id]);
        return;
      }
      try {
        await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          vapidDetails: { subject: keys.subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
          TTL: TOO_OLD_MS / 1000,
          timeout: SEND_TIMEOUT_MS,
        });
        delivered += 1;
        await db.query('UPDATE push_subscriptions SET last_ok_at = $2 WHERE id = $1', [s.id, clock()]);
      } catch (err) {
        // The browser is gone for good.
        if (err.statusCode === 404 || err.statusCode === 410) {
          await db.query('DELETE FROM push_subscriptions WHERE id = $1', [s.id]);
          return;
        }
        failed += 1;
        // The error can quote the endpoint, so only its status is logged.
        logger.error(`[notify] a send failed (${err.statusCode ?? 'no answer'})`);
      }
    }));
    return failed > 0 && delivered === 0;
  }

  async function work() {
    let handled = 0;
    for (;;) {
      const rows = await takeBatch();
      if (!rows.length) break;
      for (const row of rows) {
        try {
          if (await deliver(row) && row.attempts < MAX_ATTEMPTS) continue; // its lease is the wait
          await done(row.id);
        } catch (err) {
          logger.error(`[notify] notification ${row.id} failed:`, err.message);
        }
        handled += 1;
      }
    }
    await db.query('DELETE FROM notification_outbox WHERE done_at < $1', [new Date(clock().getTime() - KEEP_MS)]);
    return handled;
  }

  // Sends everything that is ready. One drain at a time.
  async function drain(): Promise<number> {
    if (!enabled) return 0;
    while (running) await running;
    running = work().finally(() => { running = null; });
    return running;
  }

  function start() {
    if (!enabled || timer || pollMs <= 0) return;
    timer = setInterval(() => {
      if (!running) drain().catch((err) => logger.error('[notify] could not read the outbox:', err.message));
    }, pollMs);
    timer.unref?.();
  }

  async function stop() {
    clearInterval(timer);
    timer = null;
    await running?.catch(() => {});
  }

  return { enabled, drain, start, stop };
}

export { createNotifier };
