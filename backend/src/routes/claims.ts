import { Router } from 'express';
import { asyncRoute } from '../lib/errors.ts';
import { body, clipId, invalid, signatureBytes, wallet } from '../lib/validate.ts';
import { claimView } from '../clips/view.ts';

export default function claimRoutes({ claims, config, limiter }) {
  const router = Router();

  router.post('/claims/challenge', limiter('challenge', { perHour: 60 }), asyncRoute(async (req, res) => {
    const input = body(req);
    res.json(await claims.createChallenge({ clipId: clipId(input.clipId), walletAddress: wallet(input.walletAddress) }));
  }));

  router.post('/claims', limiter('claims', { perHour: 60 }), asyncRoute(async (req, res) => {
    const input = body(req);
    if (typeof input.nonce !== 'string' || !/^[0-9a-f]{48}$/.test(input.nonce)) throw invalid('nonce is not valid.');
    const claim = await claims.claim({
      clipId: clipId(input.clipId),
      walletAddress: wallet(input.walletAddress),
      nonce: input.nonce,
      signature: signatureBytes(input.signature),
    });
    res.json({ claim: claimView(claim, config.solana.cluster) });
  }));

  return router;
};
