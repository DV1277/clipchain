import { Router } from 'express';
import { asyncRoute } from '../lib/errors.ts';
import { CATEGORIES } from '../lib/validate.ts';
import { LAMPORTS_PER_SOL } from '../payout/formula.ts';

export default function metaRoutes({ db, config, driver, logger, auth }) {
  const router = Router();
  const { cluster, payoutMode, programId } = config.solana;

  router.get('/health', asyncRoute(async (req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ok', cluster, payoutMode, database: 'ok' });
    } catch (err) {
      logger.error('[health] database:', err.message);
      res.status(503).json({ status: 'error', cluster, payoutMode, database: 'error' });
    }
  }));

  router.get('/config', (req, res) => {
    res.json({
      cluster,
      payoutMode,
      programId: payoutMode === 'program' ? programId : null,
      payoutAddress: driver.address()?.toString() ?? null,
      minScore: config.bounty.minScoreX10 / 10,
      coefficientSol: config.bounty.coefficientLamports / LAMPORTS_PER_SOL,
      maxPayoutSol: config.bounty.maxPayoutLamports / LAMPORTS_PER_SOL,
      maxClipSeconds: config.limits.maxClipSeconds,
      maxClipBytes: config.limits.maxClipBytes,
      retentionDays: config.limits.retentionDays,
      categories: CATEGORIES,
      auth: auth.enabled,
      sharingOpen: Boolean(config.watch?.sharingOpen),
      watchOpen: Boolean(config.watch?.watchOpen),
      // Null when notifications are switched off.
      push: config.push ? { publicKey: config.push.publicKey } : null,
    });
  });

  // `wallets` counts wallets that were paid. A submitted address is not proof
  // that its owner ever used the site; a claim is signed.
  router.get('/stats', asyncRoute(async (req, res) => {
    const { rows: [row] } = await db.query(`SELECT
      (SELECT COUNT(*) FROM clips WHERE status = 'scored')::bigint AS clips_scored,
      COUNT(*)::bigint AS payouts_confirmed,
      COALESCE(SUM(lamports), 0)::bigint AS lamports_paid,
      COUNT(DISTINCT wallet_address)::bigint AS wallets
      FROM claims WHERE status = 'confirmed'`);
    res.json({
      clipsScored: row.clips_scored,
      payoutsConfirmed: row.payouts_confirmed,
      solPaid: row.lamports_paid / LAMPORTS_PER_SOL,
      wallets: row.wallets,
    });
  }));

  return router;
};
