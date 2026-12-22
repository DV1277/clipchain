// Claiming a bounty to a wallet already verified on the account. The signature
// that added the wallet proved it is theirs, so there is no second one.
import { Router } from 'express';
import { asyncRoute } from '../lib/errors.ts';
import { body, clipId, wallet } from '../lib/validate.ts';
import { claimView } from '../clips/view.ts';
import { requireAccount } from '../auth/session.ts';

export default function claimClipRoutes({ claims, config, limiter }) {
  const router = Router();

  router.post('/clips/:id/claim', limiter('claim-clip', { perHour: 60 }), requireAccount, asyncRoute(async (req, res) => {
    const claim = await claims.claimForAccount({
      clipId: clipId(req.params.id), userId: req.userId, walletAddress: wallet(body(req).walletAddress),
    });
    res.json({ claim: claimView(claim, config.solana.cluster) });
  }));

  return router;
}
