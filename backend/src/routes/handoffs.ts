// One-time links, for a phone or second device where no wallet can connect. A
// link sets where one clip's bounty goes, once, within 10 minutes. It signs
// nobody in and shows nothing but that clip's title and score.
import { Router } from 'express';
import { createHash, randomBytes } from 'crypto';
import nacl from 'tweetnacl';
import { PublicKey } from '@solana/web3.js';
import { ApiError, asyncRoute } from '../lib/errors.ts';
import { body, clipId, signatureBytes, wallet } from '../lib/validate.ts';
import { claimView } from '../clips/view.ts';
import { requireUser } from '../auth/session.ts';
import { LAMPORTS_PER_SOL } from '../payout/formula.ts';

const TTL_MS = 10 * 60 * 1000;
const CODE = /^[A-Za-z0-9_-]{22}$/;
// Only the hash is stored, and looked up by it: comparing hashes tells a
// guesser nothing about the code.
const hashCode = (code: string) => createHash('sha256').update(code).digest('hex');

export default function handoffRoutes({ db, config, claims, clock, limiter }) {
  const router = Router();
  const site = config.frontendUrl.replace(/\/+$/, '');
  const { cluster } = config.solana;

  // What the wallet signs. It names the clip, the amount and Clipchain.
  const messageFor = (handoff, lamports: number) => [
    'Clipchain bounty claim',
    '',
    'Send the bounty for this clip to the wallet that signs this message. It costs nothing and cannot move your funds.',
    '',
    `Clip: ${handoff.clip_id}`,
    `Amount: ${lamports / LAMPORTS_PER_SOL} SOL`,
    `Network: ${cluster}`,
    `Link: ${handoff.code_hash.slice(0, 16)}`,
    `Expires: ${new Date(handoff.expires_at).toISOString()}`,
  ].join('\n');

  async function load(code: string) {
    const notFound = () => new ApiError(404, 'handoff_not_found', 'This link does not work. Make a new one.');
    if (!CODE.test(code)) throw notFound();
    const { rows: [handoff] } = await db.query('SELECT * FROM handoffs WHERE code_hash = $1', [hashCode(code)]);
    if (!handoff) throw notFound();
    if (handoff.used_at) throw new ApiError(410, 'handoff_used', 'This link has already been used.');
    if (handoff.expires_at <= clock()) throw new ApiError(410, 'handoff_expired', 'This link has expired. Make a new one.');
    const clip = await claims.checkClaimable(handoff.clip_id, handoff.user_id);
    return { handoff, clip, message: messageFor(handoff, clip.payout_lamports) };
  }

  router.post('/handoffs', limiter('handoffs', { perHour: 30 }), requireUser, asyncRoute(async (req, res) => {
    const clip = await claims.checkClaimable(clipId(body(req).clipId), req.userId);
    const code = randomBytes(16).toString('base64url');
    const now = clock();
    const expiresAt = new Date(now.getTime() + TTL_MS);
    await db.transaction(async (tx) => {
      // Only the newest link for a clip works.
      await tx.query('DELETE FROM handoffs WHERE (clip_id = $1 AND used_at IS NULL) OR expires_at < $2', [clip.id, now]);
      await tx.query(
        'INSERT INTO handoffs (code_hash, clip_id, user_id, expires_at) VALUES ($1, $2, $3, $4)',
        [hashCode(code), clip.id, req.userId, expiresAt],
      );
    });
    res.status(201).json({ code, url: `${site}/claim/${code}`, expiresAt: expiresAt.toISOString() });
  }));

  router.get('/handoffs/:code', limiter('handoff', { perHour: 120 }), asyncRoute(async (req, res) => {
    const { handoff, clip, message } = await load(req.params.code);
    res.json({
      clip: { id: clip.id, title: clip.title, score: clip.score_x10 === null ? null : clip.score_x10 / 10 },
      lamports: clip.payout_lamports,
      sol: clip.payout_lamports / LAMPORTS_PER_SOL,
      network: cluster,
      expiresAt: new Date(handoff.expires_at).toISOString(),
      message,
    });
  }));

  router.post('/handoffs/:code/claim', limiter('handoff-claim', { perHour: 60 }), asyncRoute(async (req, res) => {
    const input = body(req);
    const { handoff, clip, message } = await load(req.params.code);
    const walletAddress = wallet(input.walletAddress);
    if (input.message !== message) throw new ApiError(400, 'invalid_message', 'The signed message is not the one Clipchain asked for.');
    const valid = nacl.sign.detached.verify(
      Buffer.from(message, 'utf8'), signatureBytes(input.signature) as Uint8Array, new PublicKey(walletAddress).toBytes(),
    );
    if (!valid) throw new ApiError(401, 'bad_signature', 'The signature does not match this wallet.');
    const claim = await claims.claimForHandoff({
      clipId: clip.id, userId: handoff.user_id, walletAddress, codeHash: handoff.code_hash,
    });
    res.json({ claim: claimView(claim, cluster) });
  }));

  return router;
}
