const { Router } = require('express');
const { asyncRoute } = require('../lib/errors');
const { body, clipId, invalid, signatureBytes, wallet } = require('../lib/validate');
const { claimView } = require('../clips/view');

module.exports = function claimRoutes({ claims, config, limiter }) {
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
