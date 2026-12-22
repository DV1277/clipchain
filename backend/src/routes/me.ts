// The signed-in person: profile, sign-in methods and deleting the account.
import { Router } from 'express';
import { ApiError, asyncRoute } from '../lib/errors.ts';
import { body } from '../lib/validate.ts';
import { describeMe, removeMethod } from '../auth/accounts.ts';
import { deleteAccount } from '../auth/erase.ts';
import { requireAccount, requireUser } from '../auth/session.ts';

// Twenty characters at most, so a handle can never be a wallet address (32 to 44).
export const HANDLE = /^[a-z0-9_]{3,20}$/;

export default function meRoutes(context) {
  const { db, auth, sessions, limiter } = context;
  const router = Router();
  const me = (userId: string) => describeMe(db, userId, auth.enabled.email);
  const writes = limiter('account', { perHour: 60 });

  router.get('/me', requireUser, asyncRoute(async (req, res) => {
    res.json(await me(req.userId));
  }));

  router.patch('/me', writes, requireAccount, asyncRoute(async (req, res) => {
    const { handle } = body(req);
    if (typeof handle !== 'string' || !HANDLE.test(handle)) {
      throw new ApiError(400, 'handle_invalid', 'A handle is 3 to 20 characters: a to z, 0 to 9 and _.');
    }
    try {
      await db.query('UPDATE users SET handle = $2, updated_at = $3 WHERE id = $1', [req.userId, handle, context.clock()]);
    } catch (err) {
      if (err.code === '23505') throw new ApiError(409, 'handle_taken', 'That handle is taken.');
      throw err;
    }
    res.json(await me(req.userId));
  }));

  router.delete('/me', writes, requireUser, asyncRoute(async (req, res) => {
    await deleteAccount(context, req.userId);
    // The session went with the account; this clears the cookie.
    const { headers } = await auth.instance.api.signOut({ headers: await sessions.headersOf(req), returnHeaders: true });
    res.append('Set-Cookie', headers.getSetCookie());
    res.json({ deleted: true });
  }));

  router.delete('/me/methods/:kind/:id', writes, requireAccount, asyncRoute(async (req, res) => {
    await removeMethod(db, req.userId, req.params.kind, req.params.id, auth.enabled.email);
    res.json(await me(req.userId));
  }));

  return router;
}
