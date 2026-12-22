import { randomBytes, randomUUID } from 'crypto';
import nacl from 'tweetnacl';
import { PublicKey } from '@solana/web3.js';
import { ApiError } from '../lib/errors.ts';
import { lock } from '../db/index.ts';
import { redact } from '../auth/redact.ts';
import { isPayable } from '../clips/view.ts';
import { LAMPORTS_PER_SOL } from './formula.ts';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
// How long a claim request waits for the network before answering "pending".
const CONFIRM_WAIT_MS = 30 * 1000;
const POLL_MS = 1500;
// A claim this old with no signature was abandoned before anything was sent.
const UNSIGNED_STALE_MS = 2 * 60 * 1000;

// May this clip be paid to its account? Where it goes is chosen at claim time,
// so unlike the older flow no wallet is needed on the clip itself.
const isClaimable = (clip) => clip.status === 'scored' && !clip.demo && !clip.deleted_at
  && Boolean(clip.sha256) && Number(clip.payout_lamports) > 0;

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const errors = {
  notFound: () => new ApiError(404, 'not_found', 'There is no clip with that id.'),
  notEligible: (reason) => new ApiError(422, 'not_eligible', reason || 'This clip cannot be paid.'),
  walletMismatch: () => new ApiError(403, 'wallet_mismatch', 'Only the wallet that submitted this clip can claim its bounty.'),
  badSignature: () => new ApiError(401, 'bad_signature', 'The signature does not match this claim.'),
  challengeExpired: () => new ApiError(410, 'challenge_expired', 'This claim request has expired or was already used. Please start again.'),
  alreadyClaimed: () => new ApiError(409, 'already_claimed', 'The bounty for this clip has already been claimed.'),
  walletNotVerified: () => new ApiError(403, 'wallet_not_verified', 'Add this wallet to your account first.'),
  handoffUsed: () => new ApiError(410, 'handoff_used', 'This link has already been used.'),
  dailyCap: () => new ApiError(429, 'daily_cap_reached', 'The daily payout limit has been reached. Please try again tomorrow.'),
  unavailable: () => new ApiError(503, 'payout_unavailable', 'Payouts are not available right now. Nothing was sent. Please try again later.'),
};

// Who may ask for a payment:
//
//   challenge  A signature from the wallet named on the clip (routes/claims.ts).
//   account    The clip's owner, to a wallet verified on their account.
//   handoff    Whoever holds the owner's one-time link, to the wallet that signs.
//
// How a clip is paid at most once, whoever asks:
//
//   1. reserve  In one locked transaction: check the asker (and use up the
//               challenge or link), check the daily cap, and insert the claim.
//               Unique indexes on clip_id and clip_hash back this up.
//   2. prepare  Sign a transfer without sending it.
//   3. save     Store the signature, but only if the row still holds no
//               signature (compare-and-set). Of any number of requests or
//               servers, one wins. Only the winner goes on.
//   4. submit   Send the transfer and follow its status.
//
// A crash after step 3 leaves a signature to look up. A claim goes back to step
// 1 only once the network shows that the old transfer failed or can no longer
// land, so two live transfers never exist for one clip.
function createClaims({ db, driver, config, clock, logger, confirmWaitMs = CONFIRM_WAIT_MS, pollMs = POLL_MS }) {
  const { cluster } = config.solana;

  async function loadPayableClip(clipId, walletAddress) {
    const { rows } = await db.query('SELECT * FROM clips WHERE id = $1', [clipId]);
    const clip = rows[0];
    if (!clip || clip.deleted_at) throw errors.notFound();
    if (!isPayable(clip)) throw errors.notEligible(clip.payout_reason);
    if (clip.wallet_address !== walletAddress) throw errors.walletMismatch();
    return clip;
  }

  async function findClaim(clip, conn = db) {
    const { rows } = await conn.query('SELECT * FROM claims WHERE clip_id = $1 OR clip_hash = $2', [clip.id, clip.sha256]);
    return rows[0] || null;
  }

  function assertClaimable(clip, claim) {
    if (claim && (claim.status === 'confirmed' || claim.clip_id !== clip.id)) throw errors.alreadyClaimed();
  }

  // Another account's clip is reported like one that does not exist.
  async function loadOwnClip(conn, clipId, userId, { forUpdate = false } = {}) {
    const { rows } = await conn.query(
      `SELECT * FROM clips WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL${forUpdate ? ' FOR UPDATE' : ''}`,
      [clipId, userId],
    );
    if (!rows[0]) throw errors.notFound();
    return rows[0];
  }

  // Throws unless the owner could claim this clip now.
  async function checkClaimable(clipId, userId) {
    const clip = await loadOwnClip(db, clipId, userId);
    if (!isClaimable(clip)) throw errors.notEligible(clip.payout_reason);
    assertClaimable(clip, await findClaim(clip));
    if (!driver.address()) throw errors.unavailable();
    return clip;
  }

  async function assertVerified(conn, userId, walletAddress) {
    const { rows } = await conn.query('SELECT 1 FROM wallets WHERE user_id = $1 AND address = $2', [userId, walletAddress]);
    if (!rows.length) throw errors.walletNotVerified();
  }

  async function createChallenge({ clipId, walletAddress }) {
    const clip = await loadPayableClip(clipId, walletAddress);
    assertClaimable(clip, await findClaim(clip));
    if (!driver.address()) throw errors.unavailable();

    const nonce = randomBytes(24).toString('hex');
    const expiresAt = new Date(clock().getTime() + CHALLENGE_TTL_MS);
    const message = [
      'Clipchain bounty claim',
      '',
      'Sign this message to prove you own this wallet. It does not cost anything and does not move any of your funds.',
      '',
      `Clip: ${clip.id}`,
      `Amount: ${clip.payout_lamports / LAMPORTS_PER_SOL} SOL`,
      `Wallet: ${walletAddress}`,
      `Network: ${cluster}`,
      `Nonce: ${nonce}`,
      `Expires: ${expiresAt.toISOString()}`,
    ].join('\n');
    await db.query(
      'INSERT INTO claim_challenges (nonce, clip_id, wallet_address, message, expires_at) VALUES ($1, $2, $3, $4, $5)',
      [nonce, clip.id, walletAddress, message, expiresAt],
    );
    return { nonce, message, expiresAt: expiresAt.toISOString() };
  }

  async function verifyChallenge({ clipId, walletAddress, nonce, signature }) {
    const { rows } = await db.query(
      'SELECT * FROM claim_challenges WHERE nonce = $1 AND clip_id = $2 AND wallet_address = $3',
      [nonce, clipId, walletAddress],
    );
    const challenge = rows[0];
    if (!challenge || challenge.used_at || challenge.expires_at <= clock()) throw errors.challengeExpired();
    const valid = nacl.sign.detached.verify(
      Buffer.from(challenge.message, 'utf8'), signature, new PublicKey(walletAddress).toBytes(),
    );
    if (!valid) throw errors.badSignature();
  }

  async function claim({ clipId, walletAddress, nonce, signature }) {
    const clip = await loadPayableClip(clipId, walletAddress);
    const existing = await findClaim(clip);
    assertClaimable(clip, existing);
    await verifyChallenge({ clipId, walletAddress, nonce, signature });

    return send(clip, existing, walletAddress, async (tx, now) => {
      const used = await tx.query(
        'UPDATE claim_challenges SET used_at = $2 WHERE nonce = $1 AND used_at IS NULL AND expires_at > $2 RETURNING nonce',
        [nonce, now],
      );
      if (!used.rows.length) throw errors.challengeExpired();
    });
  }

  async function claimForAccount({ clipId, userId, walletAddress }) {
    const clip = await loadOwnClip(db, clipId, userId);
    await assertVerified(db, userId, walletAddress);
    if (!isClaimable(clip)) throw errors.notEligible(clip.payout_reason);
    const existing = await findClaim(clip);
    assertClaimable(clip, existing);
    if (!driver.address()) throw errors.unavailable();
    // Checked again under the locks: the clip may have been deleted, or the
    // wallet removed, since.
    return send(clip, existing, walletAddress, async (tx) => {
      await loadOwnClip(tx, clipId, userId, { forUpdate: true });
      await assertVerified(tx, userId, walletAddress);
    });
  }

  // The caller has checked the wallet's signature. The link is used up in the
  // reserving transaction, so it works once.
  async function claimForHandoff({ clipId, userId, walletAddress, codeHash }) {
    const clip = await checkClaimable(clipId, userId);
    return send(clip, await findClaim(clip), walletAddress, async (tx, now) => {
      const used = await tx.query(
        `UPDATE handoffs SET used_at = $2, wallet_address = $3
         WHERE code_hash = $1 AND used_at IS NULL AND expires_at > $2 RETURNING code_hash`,
        [codeHash, now, walletAddress],
      );
      if (!used.rows.length) throw errors.handoffUsed();
      await loadOwnClip(tx, clipId, userId, { forUpdate: true });
    });
  }

  async function send(clip, existing, recipient, authorise) {
    // Find out what happened to an earlier attempt before anything else.
    if (existing?.status === 'pending' && existing.signature) await settle(existing);

    const { claim: reserved, send: mayPay } = await reserve(clip, recipient, authorise);
    return mayPay ? pay(clip, reserved) : reserved;
  }

  const reserve = (clip, recipient, authorise) => db.transaction(async (tx) => {
    await lock(tx, 'claims');
    const now = clock();
    await authorise(tx, now);

    const current = await findClaim(clip, tx);
    if (current && current.clip_id !== clip.id) throw errors.alreadyClaimed();
    // An earlier attempt paid, or still might. Report it and send nothing.
    if (current?.status === 'confirmed' || (current?.status === 'pending' && current.signature)) {
      return { claim: current, send: false };
    }
    // Reserved but never signed. compare-and-set in pay() decides who continues.
    // A request naming another wallet waits until this one is given up.
    if (current?.status === 'pending') return { claim: current, send: current.wallet_address === recipient };

    const { rows: [{ total }] } = await tx.query(
      `SELECT COALESCE(SUM(lamports), 0)::bigint AS total FROM claims
       WHERE status IN ('pending', 'confirmed') AND created_at > $1`,
      [new Date(now.getTime() - DAY_MS)],
    );
    if (total + clip.payout_lamports > config.bounty.dailyCapLamports) throw errors.dailyCap();

    // created_at moves forward on a retry so the cap counts it on the day it is paid.
    const { rows } = current
      ? await tx.query(
        `UPDATE claims SET status = 'pending', signature = NULL, last_valid_block_height = NULL, error = NULL,
           lamports = $2, payout_mode = $3, created_at = $4, wallet_address = $5 WHERE id = $1 RETURNING *`,
        [current.id, clip.payout_lamports, driver.mode, now, recipient],
      )
      : await tx.query(
        `INSERT INTO claims (id, clip_id, clip_hash, wallet_address, lamports, payout_mode, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [randomUUID(), clip.id, clip.sha256, recipient, clip.payout_lamports, driver.mode, now],
      );
    return { claim: rows[0], send: true };
  });

  async function pay(clip, claimRow) {
    let prepared;
    try {
      prepared = await driver.prepare({
        clipHashHex: clip.sha256, recipient: claimRow.wallet_address, scoreX10: clip.score_x10, lamports: claimRow.lamports,
      });
    } catch (err) {
      // RPC errors can name the accounts involved.
      logger.error(`[claims] could not prepare the payout for clip ${clip.id}:`, redact(err.message));
      await db.query(
        `UPDATE claims SET status = 'failed', error = $2
         WHERE id = $1 AND status = 'pending' AND signature IS NULL AND wallet_address = $3`,
        [claimRow.id, err.message, claimRow.wallet_address],
      );
      // The on-chain program can refuse for a reason the user should hear.
      const specific = { already_claimed: errors.alreadyClaimed, daily_cap_reached: errors.dailyCap, not_eligible: () => errors.notEligible(err.message) };
      throw (specific[err.code] || errors.unavailable)();
    }

    const { rows } = await db.query(
      `UPDATE claims SET signature = $2, last_valid_block_height = $3
       WHERE id = $1 AND status = 'pending' AND signature IS NULL AND wallet_address = $4 RETURNING *`,
      [claimRow.id, prepared.signature, prepared.lastValidBlockHeight, claimRow.wallet_address],
    );
    if (!rows.length) return reload(claimRow.id); // Another request is paying. Drop our unsent transfer.

    // Not awaited: some drivers wait for confirmation here. An error does not
    // prove that the transfer was lost, so the claim stays pending and status()
    // decides.
    Promise.resolve()
      .then(() => driver.submit(prepared))
      .catch((err) => logger.error(`[claims] sending ${prepared.signature} reported:`, redact(err.message)));
    return follow(rows[0]);
  }

  async function follow(claimRow) {
    const deadline = Date.now() + confirmWaitMs;
    let current = claimRow;
    while (Date.now() < deadline) {
      await sleep(pollMs);
      current = await settle(current);
      if (current.status !== 'pending') break;
    }
    return current;
  }

  const reload = async (id) => (await db.query('SELECT * FROM claims WHERE id = $1', [id])).rows[0];

  // Brings a signed, pending claim in line with the network. Matching on the
  // signature keeps a slow check from overwriting a newer attempt.
  async function settle(claimRow) {
    let state;
    try {
      state = await driver.status({
        signature: claimRow.signature, lastValidBlockHeight: claimRow.last_valid_block_height,
      });
    } catch (err) {
      logger.error(`[claims] could not check ${claimRow.signature}:`, redact(err.message));
      return claimRow;
    }
    if (state === 'confirmed') {
      await db.query(
        `UPDATE claims SET status = 'confirmed', confirmed_at = $3, error = NULL
         WHERE id = $1 AND signature = $2 AND status = 'pending'`,
        [claimRow.id, claimRow.signature, clock()],
      );
    } else if (state === 'failed' || state === 'expired') {
      await db.query(
        `UPDATE claims SET status = 'failed', error = $3 WHERE id = $1 AND signature = $2 AND status = 'pending'`,
        [claimRow.id, claimRow.signature, state === 'failed' ? 'the network rejected the transfer' : 'the transfer expired before it was confirmed'],
      );
    } else {
      return claimRow;
    }
    return reload(claimRow.id);
  }

  // Runs on boot and on a timer. It only records outcomes and never pays: a
  // failed claim waits for its owner to ask again.
  async function settlePending() {
    await db.query(
      `UPDATE claims SET status = 'failed', error = 'interrupted before the transfer was signed'
       WHERE status = 'pending' AND signature IS NULL AND created_at < $1`,
      [new Date(clock().getTime() - UNSIGNED_STALE_MS)],
    );
    const { rows } = await db.query(`SELECT * FROM claims WHERE status = 'pending' AND signature IS NOT NULL ORDER BY created_at`);
    for (const row of rows) await settle(row);
    return rows.length;
  }

  return { createChallenge, claim, claimForAccount, claimForHandoff, checkClaimable, settlePending };
}

export { createClaims, isClaimable };
