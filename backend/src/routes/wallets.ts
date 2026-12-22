// The wallets on an account. Adding one takes a signature made for exactly
// that, by this account.
import { Router } from 'express';
import { asyncRoute } from '../lib/errors.ts';
import { body, wallet } from '../lib/validate.ts';
import { attachWallet, confirmJoin, listWallets, removeMethod, setPrimaryWallet } from '../auth/accounts.ts';
import { requireAccount } from '../auth/session.ts';

export default function walletRoutes({ db, auth, clock, limiter }) {
  const router = Router();
  const writes = limiter('wallets', { perHour: 30 });
  const wallets = async (userId: string) => ({ wallets: await listWallets(db, userId) });

  router.get('/me/wallets', requireAccount, asyncRoute(async (req, res) => {
    res.json(await wallets(req.userId));
  }));

  router.post('/me/wallets', writes, requireAccount, asyncRoute(async (req, res) => {
    const address = await auth.siws.verify(body(req), 'add-wallet', req.userId);
    res.json(await attachWallet(db, req.userId, address, clock()));
  }));

  router.post('/me/wallets/join', writes, requireAccount, asyncRoute(async (req, res) => {
    const { movedClips } = await confirmJoin(db, req.userId, body(req).joinToken, clock());
    res.json({ status: 'joined', movedClips });
  }));

  router.put('/me/wallets/:address/primary', writes, requireAccount, asyncRoute(async (req, res) => {
    await setPrimaryWallet(db, req.userId, wallet(req.params.address));
    res.json(await wallets(req.userId));
  }));

  router.delete('/me/wallets/:address', writes, requireAccount, asyncRoute(async (req, res) => {
    await removeMethod(db, req.userId, 'wallet', wallet(req.params.address), auth.enabled.email);
    res.json(await wallets(req.userId));
  }));

  return router;
}
