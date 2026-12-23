// What happens to clips and wallets as people sign in, join, leave and delete.
// Every change to more than one row is one transaction.
import { randomBytes, randomUUID } from 'crypto';
import type { Me, SignInMethod, Wallet, WalletAttachResponse } from '../../../shared/account.ts';
import { ApiError } from '../lib/errors.ts';
import { movePush } from '../notify/outbox.ts';
import { putOnce, sha256, takeOnce } from './siws.ts';

const JOIN_TTL_MS = 5 * 60 * 1000;

// Wallet, temporary and merged accounts carry an address that cannot receive
// mail. It is never shown and never accepted for email sign-in.
const isPlaceholderEmail = (email: string) => email.toLowerCase().endsWith('.invalid');
const shortAddress = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

const notSignedIn = () => new ApiError(401, 'not_signed_in', 'Please sign in first.');
const joinExpired = () => new ApiError(410, 'join_expired', 'That request has expired. Please sign with the wallet again.');

// The clips a person would call theirs: submitted and not deleted.
const countClips = async (conn, userId: string): Promise<number> => (await conn.query(
  `SELECT COUNT(*)::int AS n FROM clips WHERE user_id = $1 AND deleted_at IS NULL AND status <> 'awaiting_upload'`,
  [userId],
)).rows[0].n;

// Locks the account's row, so two changes to one account run one at a time.
// Two accounts are always locked in the same order, to avoid a deadlock.
async function lockUsers(tx, ...ids: string[]) {
  const found = new Map<string, any>();
  for (const id of [...new Set(ids)].sort()) {
    const { rows } = await tx.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [id]);
    if (rows[0]) found.set(id, rows[0]);
  }
  return found;
}

// False if another account already has this wallet. The first wallet of an
// account is its main one. Call with the user's row locked.
async function insertWallet(tx, userId: string, address: string, now: Date): Promise<boolean> {
  const { rows } = await tx.query(
    `INSERT INTO wallets (address, user_id, is_primary, verified_at)
     VALUES ($1, $2, NOT EXISTS (SELECT 1 FROM wallets WHERE user_id = $2), $3)
     ON CONFLICT (address) DO NOTHING RETURNING address`,
    [address, userId, now],
  );
  return rows.length > 0;
}

// Clips sent in earlier with this wallet as the payout address, by nobody or by
// a temporary account, now that someone has proven they own the wallet.
const adoptClips = (tx, userId: string, address: string) => tx.query(
  `UPDATE clips SET user_id = $1
   WHERE wallet_address = $2 AND deleted_at IS NULL
     AND (user_id IS NULL OR user_id IN (SELECT id FROM users WHERE is_temporary))`,
  [userId, address],
);

// Guesses in Watch go with their account: without them, someone who has seen a
// score could sign in or join accounts and guess that clip again. Where both
// guessed one clip, the guess of the account that stays stands, and the other
// goes with the account that is deleted.
const moveCalls = (tx, fromId: string, toId: string) => tx.query(
  `UPDATE calls SET user_id = $2
   WHERE user_id = $1 AND clip_id NOT IN (SELECT clip_id FROM calls WHERE user_id = $2)`,
  [fromId, toId],
);

const walletOwner = async (conn, address: string): Promise<string | null> => (
  await conn.query('SELECT user_id FROM wallets WHERE address = $1', [address])
).rows[0]?.user_id ?? null;

// Call only after the wallet's signature has been checked.
async function signInWallet(db, address: string, now: Date): Promise<{ userId: string; isNewUser: boolean }> {
  const taken = new Error('wallet was added by another request');
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.transaction(async (tx) => {
        const owner = await walletOwner(tx, address);
        if (owner) return { userId: owner, isNewUser: false };
        const id = randomUUID();
        await tx.query(
          `INSERT INTO users (id, name, email, created_at, updated_at) VALUES ($1, '', $2, $3, $3)`,
          [id, `wallet-${id}@wallet.invalid`, now],
        );
        if (!await insertWallet(tx, id, address, now)) throw taken;
        await adoptClips(tx, id, address);
        return { userId: id, isNewUser: true };
      });
    } catch (err) {
      if (err !== taken || attempt >= 2) throw err;
    }
  }
}

// A signed-in person proved they own a wallet. It joins their account, unless
// it already has an account with clips: then nothing changes until they say so.
function attachWallet(db, userId: string, address: string, now: Date): Promise<WalletAttachResponse> {
  const added = { status: 'wallet_added' as const, userId };
  return db.transaction(async (tx) => {
    const before = await walletOwner(tx, address);
    const users = await lockUsers(tx, userId, ...(before ? [before] : []));
    if (!users.has(userId)) throw notSignedIn();
    const owner = await walletOwner(tx, address);
    if (owner === userId) return added;
    if (owner !== before) throw joinExpired(); // it moved while we were looking

    if (owner) {
      const clipCount = await countClips(tx, owner);
      if (clipCount > 0) {
        const joinToken = randomBytes(32).toString('base64url');
        const expiresAt = new Date(now.getTime() + JOIN_TTL_MS);
        await putOnce(tx, `join:${sha256(joinToken)}`, { userId, fromUserId: owner, address }, expiresAt, now);
        return { status: 'join_needed', clipCount, joinToken, expiresAt: expiresAt.toISOString() };
      }
      // No clips to ask about: only the wallet moves.
      await tx.query('DELETE FROM wallets WHERE address = $1', [address]);
      await promoteWallet(tx, owner);
    }
    if (!await insertWallet(tx, userId, address, now)) throw joinExpired();
    await adoptClips(tx, userId, address);
    // An account with no way left to sign in could never be reached again.
    if (owner && !(await signInMethods(tx, owner, true)).length) {
      await tx.query('UPDATE clips SET user_id = $2 WHERE user_id = $1', [owner, userId]);
      await movePush(tx, owner, userId);
      await moveCalls(tx, owner, userId);
      await tx.query('DELETE FROM users WHERE id = $1', [owner]);
    }
    return added;
  });
}

// The person confirmed: everything of the wallet's account moves to this one.
function confirmJoin(db, userId: string, joinToken: unknown, now: Date): Promise<{ movedClips: number }> {
  if (typeof joinToken !== 'string' || joinToken.length > 100) throw joinExpired();
  return db.transaction(async (tx) => {
    const pending = await takeOnce(tx, `join:${sha256(joinToken)}`, now);
    // Throwing rolls the delete back, so someone else's token is not used up.
    if (!pending || pending.userId !== userId) throw joinExpired();
    const { fromUserId: from, address } = pending;
    const users = await lockUsers(tx, userId, from);
    const [keep, gone] = [users.get(userId), users.get(from)];
    if (!keep || !gone || await walletOwner(tx, address) !== from) throw joinExpired();

    const movedClips = await countClips(tx, from);
    await tx.query(
      'UPDATE wallets SET is_primary = false WHERE user_id = $2 AND EXISTS (SELECT 1 FROM wallets WHERE user_id = $1 AND is_primary)',
      [userId, from],
    );
    for (const table of ['clips', 'wallets', 'accounts', 'passkeys', 'handoffs']) {
      await tx.query(`UPDATE ${table} SET user_id = $1 WHERE user_id = $2`, [userId, from]);
    }
    await movePush(tx, from, userId);
    await moveCalls(tx, from, userId);
    await tx.query('DELETE FROM users WHERE id = $1', [from]);
    // Keep what the other account had and this one lacks.
    if (gone.email_verified && !isPlaceholderEmail(gone.email) && isPlaceholderEmail(keep.email)) {
      await tx.query('UPDATE users SET email = $2, email_verified = true, updated_at = $3 WHERE id = $1', [userId, gone.email, now]);
    }
    if (!keep.handle && gone.handle) await tx.query('UPDATE users SET handle = $2 WHERE id = $1', [userId, gone.handle]);
    return { movedClips };
  });
}

// A temporary account signed in. Better Auth deletes it after this returns, and
// only if it returns.
const moveTemporary = (db, fromId: string, toId: string) => db.transaction(async (tx) => {
  if (fromId === toId) return;
  const { rows } = await tx.query('SELECT 1 FROM users WHERE id = $1 AND is_temporary FOR UPDATE', [fromId]);
  if (!rows.length) return;
  await tx.query('UPDATE clips SET user_id = $1 WHERE user_id = $2', [toId, fromId]);
  await tx.query('UPDATE handoffs SET user_id = $1 WHERE user_id = $2', [toId, fromId]);
  await movePush(tx, fromId, toId);
  await moveCalls(tx, fromId, toId);
});

async function listWallets(conn, userId: string): Promise<Wallet[]> {
  const { rows } = await conn.query(
    'SELECT address, is_primary, verified_at FROM wallets WHERE user_id = $1 ORDER BY is_primary DESC, verified_at, address',
    [userId],
  );
  return rows.map((row) => ({ address: row.address, isPrimary: row.is_primary, verifiedAt: new Date(row.verified_at).toISOString() }));
}

// Every way this account can be signed in to. Email counts only for a proven
// address, and only while email sign-in is switched on.
async function signInMethods(conn, userId: string, emailEnabled: boolean): Promise<SignInMethod[]> {
  const methods: SignInMethod[] = (await listWallets(conn, userId))
    .map((w) => ({ kind: 'wallet', id: w.address, label: shortAddress(w.address) }));
  const { rows: accounts } = await conn.query(
    `SELECT id, provider_id FROM accounts WHERE user_id = $1 AND provider_id IN ('google', 'apple') ORDER BY created_at`, [userId],
  );
  methods.push(...accounts.map((a) => ({ kind: a.provider_id, id: a.id, label: a.provider_id === 'google' ? 'Google' : 'Apple' })));
  const { rows: [user] } = await conn.query('SELECT email, email_verified FROM users WHERE id = $1', [userId]);
  if (emailEnabled && user?.email_verified && !isPlaceholderEmail(user.email)) {
    methods.push({ kind: 'email', id: 'email', label: user.email });
  }
  const { rows: passkeys } = await conn.query('SELECT id, name FROM passkeys WHERE user_id = $1 ORDER BY created_at', [userId]);
  methods.push(...passkeys.map((p) => ({ kind: 'passkey' as const, id: p.id, label: p.name || 'Passkey' })));
  return methods;
}

// Gives an account that lost its main wallet another one.
const promoteWallet = (tx, userId: string) => tx.query(
  `UPDATE wallets SET is_primary = true WHERE address = (
     SELECT address FROM wallets WHERE user_id = $1 ORDER BY verified_at, address LIMIT 1
   ) AND NOT EXISTS (SELECT 1 FROM wallets WHERE user_id = $1 AND is_primary)`,
  [userId],
);

const TABLES = { wallet: ['wallets', 'address'], google: ['accounts', 'id'], apple: ['accounts', 'id'], passkey: ['passkeys', 'id'] };

// The one place a sign-in method is removed. Never the last one.
const removeMethod = (db, userId: string, kind: string, id: string, emailEnabled: boolean) => db.transaction(async (tx) => {
  if (!(await lockUsers(tx, userId)).has(userId)) throw notSignedIn();
  const methods = await signInMethods(tx, userId, emailEnabled);
  if (!Object.hasOwn(TABLES, kind) || !methods.some((m) => m.kind === kind && m.id === id)) {
    throw new ApiError(404, 'not_found', 'This account has no such sign-in method.');
  }
  if (methods.length <= 1) {
    throw new ApiError(409, 'last_sign_in_method', 'This is your only way to sign in. Add another one first.');
  }
  const [table, column] = TABLES[kind];
  await tx.query(`DELETE FROM ${table} WHERE ${column} = $1 AND user_id = $2`, [id, userId]);
  if (kind === 'wallet') await promoteWallet(tx, userId);
});

const setPrimaryWallet = (db, userId: string, address: string) => db.transaction(async (tx) => {
  await lockUsers(tx, userId);
  if (await walletOwner(tx, address) !== userId) throw new ApiError(404, 'not_found', 'This account has no such wallet.');
  await tx.query('UPDATE wallets SET is_primary = false WHERE user_id = $1 AND is_primary', [userId]);
  await tx.query('UPDATE wallets SET is_primary = true WHERE address = $1', [address]);
});

async function describeMe(db, userId: string, emailEnabled: boolean) {
  const { rows: [row] } = await db.query('SELECT * FROM users WHERE id = $1', [userId]);
  if (!row) throw notSignedIn();
  const user: Me = {
    id: row.id,
    handle: row.handle,
    role: row.role,
    isTemporary: row.is_temporary,
    email: isPlaceholderEmail(row.email) ? null : row.email,
    createdAt: new Date(row.created_at).toISOString(),
  };
  return { user, wallets: await listWallets(db, userId), methods: await signInMethods(db, userId, emailEnabled) };
}

export {
  signInWallet, attachWallet, confirmJoin, moveTemporary, listWallets, signInMethods, removeMethod, setPrimaryWallet,
  describeMe, isPlaceholderEmail,
};
