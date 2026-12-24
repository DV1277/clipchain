// A copy of what Clipchain holds about the signed-in account, as one JSON file.
// Every query is by the account's own id, and each field is picked by name, so
// a new column is never sent by accident.
import { Router } from 'express';
import { ApiError, asyncRoute } from '../lib/errors.ts';
import { isPlaceholderEmail, listWallets, signInMethods } from '../auth/accounts.ts';
import { requireAccount } from '../auth/session.ts';
import { claimView } from '../clips/view.ts';
import { SHARE_HOLD_DAYS } from '../../../shared/watch.ts';

const NOT_INCLUDED = [
  'Anything we have to keep by law after a report. It is held apart from your account, and deleting the account does not delete it.',
  `Videos and still pictures. They are deleted 30 days after upload, or sooner. One you have asked to share, and nobody has decided on yet, is kept up to ${SHARE_HOLD_DAYS} days longer.`,
  'Fingerprints: the hashes made from your videos to spot copies.',
  'Sign-in secrets: session cookies, passkey keys, and Google or Apple tokens.',
  'Scrambled network addresses used for limits. They are removed after about 2 days.',
  'Comments typed with feedback. Feedback is not tied to an account, so someone else may have written them.',
];

const iso = (value) => (value ? new Date(value).toISOString() : null);

export default function exportRoutes({ db, config, auth, clock, limiter }) {
  const router = Router();
  const { cluster } = config.solana;

  async function account(userId: string) {
    const { rows: [user] } = await db.query('SELECT * FROM users WHERE id = $1', [userId]);
    if (!user) throw new ApiError(401, 'not_signed_in', 'Please sign in first.');
    // Ids are ours and passkey keys and provider tokens are secrets, so each
    // method is only its kind and the name shown for it.
    const methods = await signInMethods(db, userId, auth.enabled.email);
    return {
      handle: user.handle,
      createdAt: iso(user.created_at),
      email: isPlaceholderEmail(user.email) ? null : user.email,
      // What Google or Apple passed on, when it did.
      name: user.name || null,
      pictureUrl: user.image || null,
      signInMethods: methods.map(({ kind, label }) => ({ kind, label })),
    };
  }

  // Deleted clips are listed too: their row is still held, emptied, and a
  // payment made for one still belongs to it.
  async function clips(userId: string) {
    const { rows } = await db.query('SELECT * FROM clips WHERE user_id = $1 ORDER BY created_at, id', [userId]);
    const { rows: claims } = await db.query(
      'SELECT claims.* FROM claims JOIN clips ON clips.id = claims.clip_id WHERE clips.user_id = $1', [userId],
    );
    const byClip = new Map(claims.map((claim) => [claim.clip_id, claim]));
    return rows.map((clip) => {
      const claim = byClip.get(clip.id);
      return {
        id: clip.id,
        createdAt: iso(clip.created_at),
        status: clip.status,
        title: clip.title,
        category: clip.category,
        location: clip.location,
        score: clip.score_x10 === null ? null : clip.score_x10 / 10,
        receipt: clip.receipt,
        message: clip.message,
        trim: clip.trim_start === null || clip.trim_end === null ? null : { start: clip.trim_start, end: clip.trim_end },
        durationSeconds: clip.duration_seconds,
        consentedAt: iso(clip.consented_at),
        videoDeletedAt: iso(clip.storage_deleted_at),
        deletedAt: iso(clip.deleted_at),
        // Only clips sent in on the old website have one.
        payoutWallet: clip.wallet_address,
        claim: claim ? claimView(claim, cluster) : null,
      };
    });
  }

  async function feedback(userId: string) {
    const { rows } = await db.query(
      `SELECT f.clip_id, f.score_felt_right, f.reason_clear, f.created_at
       FROM feedback f JOIN clips c ON c.id = f.clip_id WHERE c.user_id = $1 ORDER BY f.created_at, f.id`,
      [userId],
    );
    return rows.map((row) => ({
      clipId: row.clip_id, scoreFeltRight: row.score_felt_right, reasonClear: row.reason_clear, createdAt: iso(row.created_at),
    }));
  }

  // Sharing requests for your clips. The admin's account id is not yours to
  // see, so only whether and when a person decided.
  async function shares(userId: string) {
    const { rows } = await db.query(
      `SELECT s.clip_id, s.state, s.title, s.place, s.requested_at, s.decided_at, s.reason, s.live_at
       FROM shares s JOIN clips c ON c.id = s.clip_id WHERE c.user_id = $1 ORDER BY s.requested_at, s.clip_id`,
      [userId],
    );
    return rows.map((row) => ({
      clipId: row.clip_id, state: row.state, title: row.title, place: row.place, requestedAt: iso(row.requested_at),
      decidedAt: iso(row.decided_at), reason: row.reason, liveAt: iso(row.live_at),
    }));
  }

  // Your guesses in Watch. The clip is named by the id Watch showed you.
  async function calls(userId: string) {
    const { rows } = await db.query(
      `SELECT s.public_id, k.level, k.created_at
       FROM calls k LEFT JOIN shares s ON s.clip_id = k.clip_id WHERE k.user_id = $1 ORDER BY k.created_at`,
      [userId],
    );
    return rows.map((row) => ({ watchId: row.public_id, call: row.level, createdAt: iso(row.created_at) }));
  }

  router.get('/me/export', limiter('export', { perHour: 10 }), requireAccount, asyncRoute(async (req, res) => {
    const data = {
      exportedAt: clock().toISOString(),
      account: await account(req.userId),
      wallets: await listWallets(db, req.userId),
      clips: await clips(req.userId),
      feedback: await feedback(req.userId),
      shares: await shares(req.userId),
      calls: await calls(req.userId),
      notIncluded: NOT_INCLUDED,
    };
    res.set('Cache-Control', 'private, no-store').attachment('clipchain-data.json')
      .send(JSON.stringify(data, null, 2));
  }));

  return router;
}
