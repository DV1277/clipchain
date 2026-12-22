// Notifications: this browser's subscription and the account's three switches.
// A temporary account may subscribe: the wait for a verdict often comes before
// anyone has signed in.
import { Router } from 'express';
import { ApiError, asyncRoute } from '../lib/errors.ts';
import { body, invalid } from '../lib/validate.ts';
import { requireUser } from '../auth/session.ts';
import { endpointInput, subscriptionInput } from '../notify/subscription.ts';

const MAX_PER_ACCOUNT = 10;
const COLUMNS = { scoreReady: 'score_ready', decided: 'decided', bountySent: 'bounty_sent' };

export default function pushRoutes({ db, config, clock, limiter }) {
  const router = Router();
  const writes = limiter('push', { perHour: 60 });

  async function switches(userId: string) {
    const { rows: [row] } = await db.query('SELECT * FROM push_settings WHERE user_id = $1', [userId]);
    return Object.fromEntries(Object.entries(COLUMNS).map(([name, column]) => [name, row ? row[column] : true]));
  }

  router.get('/push', requireUser, asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'private, no-store').json(await switches(req.userId));
  }));

  router.post('/push', writes, requireUser, asyncRoute(async (req, res) => {
    if (!config.push) throw new ApiError(503, 'push_off', 'Notifications are not available right now.');
    const { endpoint, p256dh, auth } = subscriptionInput(body(req));
    await db.transaction(async (tx) => {
      // An endpoint is one browser. Whoever is signed in there now gets its news.
      await tx.query(
        `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, created_at) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (endpoint) DO UPDATE SET user_id = $1, p256dh = $3, auth = $4`,
        [req.userId, endpoint, p256dh, auth, clock()],
      );
      await tx.query(
        `DELETE FROM push_subscriptions WHERE user_id = $1 AND id NOT IN (
           SELECT id FROM push_subscriptions WHERE user_id = $1 ORDER BY (endpoint = $2) DESC, created_at DESC, id DESC LIMIT ${MAX_PER_ACCOUNT}
         )`,
        [req.userId, endpoint],
      );
    });
    res.status(201).json({ subscribed: true });
  }));

  router.delete('/push', writes, requireUser, asyncRoute(async (req, res) => {
    const endpoint = endpointInput(body(req).endpoint);
    await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [endpoint, req.userId]);
    res.json({ subscribed: false });
  }));

  router.patch('/push', writes, requireUser, asyncRoute(async (req, res) => {
    const input = body(req);
    const changes = Object.entries(COLUMNS).filter(([name]) => input[name] !== undefined);
    if (!changes.length || changes.some(([name]) => typeof input[name] !== 'boolean')) {
      throw invalid('Send scoreReady, decided or bountySent as true or false.');
    }
    await db.transaction(async (tx) => {
      await tx.query('INSERT INTO push_settings (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [req.userId]);
      for (const [name, column] of changes) {
        await tx.query(`UPDATE push_settings SET ${column} = $2 WHERE user_id = $1`, [req.userId, input[name]]);
      }
    });
    res.json(await switches(req.userId));
  }));

  return router;
}
