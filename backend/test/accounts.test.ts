import test from 'node:test';
import assert from 'node:assert/strict';
import { getMigrations } from 'better-auth/db/migration';
import { authOptions } from '../src/auth/index.ts';
import { openDatabase } from '../src/db/index.ts';
import { openTestDatabase } from './helpers/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { newWallet } from './helpers/app.ts';
import { code, createAuthHarness, ORIGIN } from './helpers/auth.ts';

const FIVE_MINUTES = 5 * 60 * 1000;

async function harness(t, options = {}) {
  const h = await createAuthHarness(options);
  t.after(() => h.close());
  return h;
}

test('the hand-written tables have everything Better Auth expects', async (t) => {
  const db = await openTestDatabase();
  t.after(() => db.close());
  await migrate(db);
  const config = { env: 'test', frontendUrl: ORIGIN, solana: { cluster: 'devnet' } };
  const { options } = authOptions({ config, db, clock: () => new Date(), logger: console, emailSender: null });
  const { toBeCreated, toBeAdded } = await getMigrations(options);
  assert.deepEqual([toBeCreated.map((x) => x.table), toBeAdded.map((x) => [x.table, Object.keys(x.fields)])], [[], []]);
});

test('config says which sign-in methods are on', async (t) => {
  const h = await harness(t);
  assert.deepEqual((await h.api().get('/api/config')).body.auth, { wallet: true, google: true, apple: false, email: true, passkey: true });
  const bare = await harness(t, { tweak: (c) => { c.env = 'production'; c.auth.google = {}; }, appOptions: { emailSender: undefined } });
  assert.deepEqual((await bare.api().get('/api/config')).body.auth, { wallet: true, google: false, apple: false, email: false, passkey: true });
  await bare.api().post('/api/auth/email-otp/send-verification-otp').set('Origin', ORIGIN).send({ email: 'a@example.com', type: 'sign-in' }).expect(404);
});

test('production needs a secret, and its cookie is Secure', async (t) => {
  await assert.rejects(createAuthHarness({ tweak: (c) => { c.env = 'production'; delete c.auth.secret; } }), /BETTER_AUTH_SECRET/);
  const h = await harness(t, { tweak: (c) => { c.env = 'production'; } });
  const client = h.browser();
  const res = await h.verify(client, await h.siws(client, newWallet())).expect(200);
  assert.match(res.headers['set-cookie'].join(), /__Secure-clipchain\.session_token=.*Secure/);
});

// ---- Sign In With Solana ------------------------------------------------------

test('wallet sign-in: a session cookie that scripts cannot read, for 30 days', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  const wallet = newWallet();
  const signed = await h.siws(client, wallet);
  assert.ok(signed.message.startsWith(`localhost:3000 wants you to sign in with your Solana account:\n${signed.address}\n\n`));
  assert.ok(signed.message.includes('\nChain ID: devnet\n'));
  const res = await h.verify(client, signed).expect(200);
  assert.deepEqual([res.body.status, res.body.isNewUser], ['signed_in', true]);
  const cookie = res.headers['set-cookie'].find((c) => c.startsWith('clipchain.session_token='));
  for (const attribute of [/HttpOnly/, /SameSite=Lax/, /Max-Age=2592000/]) assert.match(cookie, attribute);

  const me = await h.me(client);
  assert.deepEqual([me.user.id, me.user.email, me.user.handle, me.user.role, me.user.isTemporary], [res.body.userId, null, null, 'user', false]);
  assert.deepEqual(me.wallets.map((w) => [w.address, w.isPrimary]), [[signed.address, true]]);
  assert.deepEqual(me.methods.map((m) => m.kind), ['wallet']);

  // The same wallet is the same account, on another device.
  const again = await h.signInWallet(h.browser(), wallet);
  assert.deepEqual([again.userId, again.isNewUser], [res.body.userId, false]);
  // No network address or browser is stored with a session.
  assert.deepEqual(await h.rows('SELECT * FROM sessions WHERE ip_address IS NOT NULL OR user_agent IS NOT NULL'), []);
});

test('wrong domain, wrong network, any changed field and a bad signature are refused', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  const wallet = newWallet();
  const refused = async (change, expected) => {
    const res = await h.verify(client, await h.siws(client, wallet, { change })).expect(400);
    assert.equal(code(res), expected);
  };
  await refused((i) => ({ ...i, domain: 'evil.example' }), 'wrong_domain');
  await refused((i) => ({ ...i, chainId: 'mainnet' }), 'wrong_network');
  await refused((i) => ({ ...i, uri: 'https://evil.example' }), 'invalid_message');
  await refused((i) => ({ ...i, statement: 'Send all my money.' }), 'invalid_message');
  await refused((i) => ({ ...i, version: '2' }), 'invalid_message');
  await refused((i) => ({ ...i, expirationTime: '2099-01-01T00:00:00.000Z' }), 'invalid_message');
  await refused((i) => ({ ...i, issuedAt: '2000-01-01T00:00:00.000Z' }), 'invalid_message');
  await refused((i) => ({ ...i, address: newWallet().publicKey.toBase58() }), 'invalid_message');

  const signed = await h.siws(client, wallet);
  const forged = { ...signed, signature: h.sign(signed.message, newWallet()) };
  assert.equal(code(await h.verify(client, forged).expect(401)), 'bad_signature');
  assert.equal(code(await h.verify(client, { ...signed, message: `${signed.message}\nResources:` }).expect(400)), 'invalid_message');
  assert.deepEqual(await h.rows('SELECT * FROM users'), []);
  // None of that used up the nonce.
  await h.verify(client, signed).expect(200);
});

test('a nonce works once and for five minutes', async (t) => {
  const h = await harness(t);
  const wallet = newWallet();
  const signed = await h.siws(h.browser(), wallet);
  await h.verify(h.browser(), signed).expect(200);
  assert.equal(code(await h.verify(h.browser(), signed).expect(410)), 'nonce_expired');

  const late = await h.siws(h.browser(), wallet);
  h.advance(FIVE_MINUTES + 1);
  assert.equal(code(await h.verify(h.browser(), late).expect(410)), 'nonce_expired');

  // Parallel replays of one message give one session.
  const raced = await h.siws(h.browser(), newWallet());
  const results = await Promise.all(Array.from({ length: 8 }, () => h.verify(h.browser(), raced)));
  assert.equal(results.filter((res) => res.status === 200).length, 1);
});

test('clips sent in earlier with a wallet move to its account at first sign-in', async (t) => {
  const h = await harness(t);
  const wallet = newWallet();
  const old = await h.submit({ n: 'old' }, wallet);
  const viaTemporary = await h.submit({ n: 'temp' }, wallet);
  const temporary = h.browser();
  await h.uploadWith(temporary);
  await h.rows('UPDATE clips SET user_id = $2 WHERE id = $1', [viaTemporary.id, (await h.me(temporary)).user.id]);
  const other = h.browser();
  const { userId: otherId } = await h.signInWallet(other);
  const owned = await h.submit({ n: 'owned' }, wallet);
  await h.rows('UPDATE clips SET user_id = $2 WHERE id = $1', [owned.id, otherId]);

  const { userId } = await h.signInWallet(h.browser(), wallet);
  const owner = async (id) => (await h.rows('SELECT user_id FROM clips WHERE id = $1', [id]))[0].user_id;
  assert.deepEqual([await owner(old.id), await owner(viaTemporary.id), await owner(owned.id)], [userId, userId, otherId]);
});

// ---- temporary accounts -------------------------------------------------------

test('uploading signed out makes a temporary account, once per browser', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  await client.get('/api/me').expect(401);
  await h.uploadWith(client);
  const first = await h.me(client);
  assert.deepEqual([first.user.isTemporary, first.user.email, first.methods], [true, null, []]);
  await h.uploadWith(client);
  assert.equal((await h.me(client)).user.id, first.user.id);
  assert.equal((await h.rows('SELECT * FROM users')).length, 1);
  // It cannot collect things that would be lost with it.
  assert.equal(code(await client.get('/api/me/wallets').expect(403)), 'sign_in_required');
  assert.equal(code(await client.patch('/api/me').send({ handle: 'temp' }).expect(403)), 'sign_in_required');
  assert.equal(code(await client.post('/api/auth/siws/nonce').send({ purpose: 'add-wallet' }).expect(403)), 'sign_in_required');
  await client.get('/api/auth/passkey/generate-register-options').expect(403);
  await client.post('/api/auth/link-social').send({ provider: 'google', callbackURL: ORIGIN }).expect(403);
  // And the public way to make one is shut.
  await h.browser().post('/api/auth/sign-in/anonymous').send({}).expect(404);
});

for (const [name, signIn] of [
  ['a wallet', (h, client) => h.signInWallet(client)],
  ['Google', (h, client) => h.signInGoogle(client, { sub: 'g-1', email: 'one@example.com' }).expect(200)],
  ['an email code', (h, client) => h.signInEmail(client, 'two@example.com')],
] as const) {
  test(`signing in with ${name} moves the temporary account's clips, then deletes it`, async (t) => {
    const h = await harness(t);
    const client = h.browser();
    const clipId = await h.uploadWith(client);
    const temporary = (await h.me(client)).user.id;
    await h.rows('UPDATE clips SET user_id = $2 WHERE id = $1', [clipId, temporary]);

    await signIn(h, client);
    const me = await h.me(client);
    assert.notEqual(me.user.id, temporary);
    assert.equal(me.user.isTemporary, false);
    assert.equal((await h.rows('SELECT user_id FROM clips WHERE id = $1', [clipId]))[0].user_id, me.user.id);
    assert.deepEqual(await h.rows('SELECT id FROM users'), [{ id: me.user.id }]);
    assert.equal((await h.rows('SELECT * FROM sessions WHERE user_id = $1', [temporary])).length, 0);
  });
}

test('if the clips cannot be moved, the temporary account is kept', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  const clipId = await h.uploadWith(client);
  const temporary = (await h.me(client)).user.id;
  await h.rows('UPDATE clips SET user_id = $2 WHERE id = $1', [clipId, temporary]);
  await h.db.exec(`CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'no'; END $$;
    CREATE TRIGGER refuse BEFORE UPDATE OF user_id ON clips FOR EACH ROW EXECUTE FUNCTION refuse()`);
  const res = await h.verify(client, await h.siws(client, newWallet()));
  assert.ok(res.status >= 500, `status ${res.status}`);
  assert.equal((await h.rows('SELECT user_id FROM clips WHERE id = $1', [clipId]))[0].user_id, temporary);
  assert.equal((await h.rows('SELECT * FROM users WHERE id = $1', [temporary])).length, 1);
});

// ---- email and Google ---------------------------------------------------------

test('email codes: hashed, five wrong tries, five minutes, five an hour per address', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  const email = 'codes@example.com';
  const send = () => client.post('/api/auth/email-otp/send-verification-otp').send({ email, type: 'sign-in' });
  const attempt = (otp) => h.browser().post('/api/auth/sign-in/email-otp').send({ email, otp });

  await send().expect(200);
  const otp = h.codes.get(email);
  assert.match(otp, /^\d{6}$/);
  assert.ok(!(await h.rows('SELECT value FROM verifications'))[0].value.includes(otp));
  const wrong = otp === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal(code(await attempt(wrong).expect(400)), 'INVALID_OTP');
  assert.equal(code(await attempt(otp).expect(403)), 'TOO_MANY_ATTEMPTS');

  for (let i = 0; i < 4; i++) await send().expect(200);
  assert.equal(code(await send().expect(429)), 'too_many_codes');
  // The limit is on the address, however it is written.
  await client.post('/api/auth/email-otp/send-verification-otp').send({ email: 'Codes@Example.com', type: 'sign-in' }).expect(429);
  h.advance(60 * 60 * 1000 + 1);
  await send().expect(200);

  // Nothing but signing in sends a code, and placeholders never receive one.
  await client.post('/api/auth/email-otp/send-verification-otp').send({ email, type: 'forget-password' }).expect(400);
  await client.post('/api/auth/email-otp/send-verification-otp').send({ email: 'wallet-x@wallet.invalid', type: 'sign-in' }).expect(400);
});

test('accounts join by email only when the provider confirms it', async (t) => {
  const h = await harness(t);
  const email = 'same@example.com';
  const byEmail = h.browser();
  await h.signInEmail(byEmail, email);
  const id = (await h.me(byEmail)).user.id;

  const unconfirmed = h.browser();
  await h.signInGoogle(unconfirmed, { sub: 'g-unverified', email, verified: false });
  await unconfirmed.get('/api/me').expect(401);
  assert.equal((await h.rows('SELECT * FROM accounts')).length, 0);

  // Nor does an unconfirmed address make a new account.
  await h.signInGoogle(h.browser(), { sub: 'g-new', email: 'nobody@example.com', verified: false }).expect(401);
  assert.equal((await h.rows('SELECT * FROM users')).length, 1);

  const confirmed = h.browser();
  await h.signInGoogle(confirmed, { sub: 'g-verified', email }).expect(200);
  const me = await h.me(confirmed);
  assert.equal(me.user.id, id);
  assert.deepEqual(me.methods.map((m) => m.kind).sort(), ['email', 'google']);
});

// ---- wallets and joining ------------------------------------------------------

test('signing with a wallet while signed in with Google or email adds it to the account', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  await h.signInGoogle(client, { sub: 'g', email: 'g@example.com' }).expect(200);
  const { user } = await h.me(client);
  const first = newWallet();
  const res = await h.verify(client, await h.siws(client, first, { purpose: 'add-wallet' })).expect(200);
  assert.deepEqual(res.body, { status: 'wallet_added', userId: user.id });

  const second = newWallet();
  await client.post('/api/me/wallets').send(await h.siws(client, second, { purpose: 'add-wallet' })).expect(200);
  const { body } = await client.get('/api/me/wallets').expect(200);
  assert.deepEqual(body.wallets.map((w) => [w.address, w.isPrimary]), [[first.publicKey.toBase58(), true], [second.publicKey.toBase58(), false]]);
  const primary = await client.put(`/api/me/wallets/${second.publicKey.toBase58()}/primary`).expect(200);
  assert.equal(primary.body.wallets.find((w) => w.isPrimary).address, second.publicKey.toBase58());
  // Either wallet now signs in to this account.
  assert.equal((await h.signInWallet(h.browser(), second)).userId, user.id);
});

test('a signature made to sign in cannot add a wallet, nor the other way, nor for another account', async (t) => {
  const h = await harness(t);
  const [a, b] = [h.browser(), h.browser()];
  await h.signInWallet(a);
  await h.signInWallet(b);
  const wallet = newWallet();
  const signIn = await h.siws(a, wallet);
  assert.equal(code(await a.post('/api/me/wallets').send(signIn).expect(410)), 'nonce_expired');
  const forA = await h.siws(a, wallet, { purpose: 'add-wallet' });
  assert.equal(code(await h.verify(h.browser(), forA).expect(410)), 'nonce_expired');
  assert.equal(code(await b.post('/api/me/wallets').send(forA).expect(410)), 'nonce_expired');
  assert.equal((await h.rows('SELECT * FROM wallets')).length, 2);
});

// An account signed in with Google, and a wallet account that already has clips.
async function twoAccounts(h) {
  const google = h.browser();
  await h.signInGoogle(google, { sub: 'g', email: 'keep@example.com' }).expect(200);
  const keep = (await h.me(google)).user.id;
  const walletClient = h.browser();
  const { userId: other, wallet } = await h.signInWallet(walletClient);
  const clips = [await h.ownClip(other), await h.ownClip(other), await h.ownClip(other)];
  const res = await h.verify(google, await h.siws(google, wallet, { purpose: 'add-wallet' })).expect(200);
  return { google, walletClient, keep, other, wallet, clips, join: res.body };
}
const ownerCounts = async (h) => Object.fromEntries((await h.rows('SELECT user_id, COUNT(*)::int AS n FROM clips GROUP BY user_id'))
  .map((row) => [row.user_id, row.n]));

test('a wallet with its own clips asks before joining, and confirming merges', async (t) => {
  const h = await harness(t);
  const { google, walletClient, keep, other, wallet, join } = await twoAccounts(h);
  assert.deepEqual([join.status, join.clipCount], ['join_needed', 3]);
  // Nothing has moved yet.
  assert.deepEqual(await ownerCounts(h), { [other]: 3 });
  assert.equal((await h.me(google)).wallets.length, 0);

  // The token is this account's alone, and using it elsewhere does not spend it.
  const thief = h.browser();
  await h.signInWallet(thief);
  assert.equal(code(await thief.post('/api/me/wallets/join').send({ joinToken: join.joinToken }).expect(410)), 'join_expired');

  const { body } = await google.post('/api/me/wallets/join').send({ joinToken: join.joinToken }).expect(200);
  assert.deepEqual(body, { status: 'joined', movedClips: 3 });
  assert.deepEqual(await ownerCounts(h), { [keep]: 3 });
  const me = await h.me(google);
  assert.deepEqual(me.wallets.map((w) => w.address), [wallet.publicKey.toBase58()]);
  assert.equal(me.user.email, 'keep@example.com');
  assert.deepEqual(await h.rows('SELECT * FROM users WHERE id = $1', [other]), []);
  await walletClient.get('/api/me').expect(401);
  await google.post('/api/me/wallets/join').send({ joinToken: join.joinToken }).expect(410);
});

test('not confirming keeps both accounts as they were, and the offer expires', async (t) => {
  const h = await harness(t);
  const { google, walletClient, keep, other, join } = await twoAccounts(h);
  h.advance(FIVE_MINUTES + 1);
  assert.equal(code(await google.post('/api/me/wallets/join').send({ joinToken: join.joinToken }).expect(410)), 'join_expired');
  assert.deepEqual(await ownerCounts(h), { [other]: 3 });
  assert.equal((await h.me(google)).user.id, keep);
  assert.equal((await h.me(walletClient)).wallets.length, 1);
});

test('a wallet account with no clips needs no question; an empty one goes away', async (t) => {
  const h = await harness(t);
  const { userId: empty, wallet } = await h.signInWallet(h.browser());
  const client = h.browser();
  await h.signInEmail(client, 'e@example.com');
  const res = await h.verify(client, await h.siws(client, wallet, { purpose: 'add-wallet' })).expect(200);
  assert.equal(res.body.status, 'wallet_added');
  assert.deepEqual(await h.rows('SELECT * FROM users WHERE id = $1', [empty]), []);
});

// ---- you ------------------------------------------------------------------------

test('the last sign-in method cannot be removed', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  const { wallet } = await h.signInWallet(client);
  const address = wallet.publicKey.toBase58();
  assert.equal(code(await client.delete(`/api/me/wallets/${address}`).expect(409)), 'last_sign_in_method');
  assert.equal(code(await client.delete(`/api/me/methods/wallet/${address}`).expect(409)), 'last_sign_in_method');

  const second = newWallet();
  await client.post('/api/me/wallets').send(await h.siws(client, second, { purpose: 'add-wallet' })).expect(200);
  // Removing both at once still leaves one.
  const both = await Promise.all([address, second.publicKey.toBase58()].map((a) => client.delete(`/api/me/wallets/${a}`)));
  assert.deepEqual(both.map((res) => res.status).sort(), [200, 409]);
  const left = both.find((res) => res.status === 200).body.wallets;
  assert.deepEqual(left.map((w) => w.isPrimary), [true]);
  // Better Auth's own ways of removing one are shut.
  await client.post('/api/auth/unlink-account').send({ providerId: 'google' }).expect(404);
  await client.post('/api/auth/passkey/delete-passkey').send({ id: 'x' }).expect(404);
});

test('a Google sign-in can be removed only while another way in remains', async (t) => {
  const h = await harness(t, { appOptions: { emailSender: null } });
  const client = h.browser();
  await h.signInGoogle(client, { sub: 'g', email: 'g@example.com' }).expect(200);
  const [google] = (await h.me(client)).methods;
  assert.equal(google.kind, 'google');
  assert.equal(code(await client.delete(`/api/me/methods/google/${google.id}`).expect(409)), 'last_sign_in_method');
  await h.verify(client, await h.siws(client, newWallet(), { purpose: 'add-wallet' })).expect(200);
  const { body } = await client.delete(`/api/me/methods/google/${google.id}`).expect(200);
  assert.deepEqual(body.methods.map((m) => m.kind), ['wallet']);
});

test('handles', async (t) => {
  const h = await harness(t);
  const [a, b] = [h.browser(), h.browser()];
  await h.signInWallet(a);
  const { wallet } = await h.signInWallet(b);
  assert.equal((await a.patch('/api/me').send({ handle: 'storm_chaser' }).expect(200)).body.user.handle, 'storm_chaser');
  assert.equal(code(await b.patch('/api/me').send({ handle: 'storm_chaser' }).expect(409)), 'handle_taken');
  for (const handle of ['ab', 'a'.repeat(21), 'Caps', 'no spaces', 'é_é', wallet.publicKey.toBase58(), 7, null]) {
    assert.equal(code(await b.patch('/api/me').send({ handle }).expect(400)), 'handle_invalid');
  }
  // Better Auth cannot be used to set it, or the role.
  await b.post('/api/auth/update-user').send({ handle: 'x_y_z', role: 'admin' }).expect(404);
});

test('sign out everywhere ends every session', async (t) => {
  const h = await harness(t);
  const [phone, desktop] = [h.browser(), h.browser()];
  const { wallet } = await h.signInWallet(phone);
  await h.signInWallet(desktop, wallet);
  await phone.post('/api/auth/revoke-sessions').send({}).expect(200);
  await phone.get('/api/me').expect(401);
  await desktop.get('/api/me').expect(401);
});

test('deleting the account removes videos and results, and keeps fingerprints', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  const { userId, wallet } = await h.signInWallet(client);
  const paid = await h.ownClip(userId);
  await client.post(`/api/clips/${paid.id}/claim`).send({ walletAddress: wallet.publicKey.toBase58() }).expect(200);
  const unfinished = await h.uploadWith(client);
  await h.rows('UPDATE clips SET user_id = $2 WHERE id = $1', [unfinished, userId]);
  const keys = (await h.rows('SELECT storage_key FROM clips')).map((row) => row.storage_key);

  const res = await client.delete('/api/me').expect(200);
  assert.deepEqual(res.body, { deleted: true });
  assert.match(res.headers['set-cookie'].join(), /clipchain\.session_token=;/);
  await client.get('/api/me').expect(401);
  assert.deepEqual(await h.rows('SELECT * FROM users WHERE id = $1', [userId]), []);
  for (const table of ['sessions', 'wallets', 'accounts', 'handoffs']) {
    assert.deepEqual(await h.rows(`SELECT * FROM ${table} WHERE user_id = $1`, [userId]), [], table);
  }
  for (const key of keys) assert.equal(await h.storage.head(key), null);

  const [clip] = await h.rows('SELECT * FROM clips WHERE id = $1', [paid.id]);
  assert.deepEqual([clip.user_id, clip.title, clip.receipt, clip.score_x10, clip.location], [null, null, null, null, null]);
  assert.equal(clip.sha256, paid.sha256);
  assert.ok(clip.frame_hashes && clip.storage_deleted_at);
  assert.equal((await h.rows('SELECT * FROM claims')).length, 1);
  await h.api().get(`/api/clips/${paid.id}`).expect(404);
});

test('a deleted clip still blocks the same file', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  const { userId } = await h.signInWallet(client);
  const spec = { frames: ['ab'] };
  const first = await h.submit(spec, newWallet());
  await h.rows('UPDATE clips SET user_id = $2 WHERE id = $1', [first.id, userId]);
  await client.delete('/api/me').expect(200);
  assert.equal((await h.submit(spec, newWallet())).status, 'duplicate');
});

// ---- cross-site requests, limits and logs ---------------------------------------

test('requests from other websites are refused', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  await h.signInWallet(client);
  for (const origin of ['https://evil.example', 'null', 'http://localhost:3001']) {
    assert.equal(code(await client.patch('/api/me').set('Origin', origin).send({ handle: 'stolen' }).expect(403)), 'forbidden_origin');
    await client.delete('/api/me').set('Origin', origin).expect(403);
    await client.post('/api/uploads').set('Origin', origin).send({ contentType: 'video/mp4', size: 5 }).expect(403);
    await client.post('/api/auth/revoke-sessions').set('Origin', origin).send({}).expect(403);
  }
  // A cross-site post that carries no cookie cannot put someone into another
  // account, or swap their session, either.
  await h.api().post('/api/uploads').set('Sec-Fetch-Site', 'cross-site').type('form').send('a=b').expect(403);
  const attacker = await h.siws(h.browser(), newWallet());
  await h.verify(h.api(), attacker).set('Origin', 'https://evil.example').expect(403);
  await h.api().post('/api/auth/sign-in/siws').set('Sec-Fetch-Site', 'cross-site').type('form').send(attacker).expect(403);
  await h.api().post('/api/auth/sign-in/siws').type('form').send(attacker).expect(415);
  // Sign-in requests are capped in size.
  assert.equal(code(await h.verify(h.browser(), { ...attacker, message: 'x'.repeat(70_000) }).expect(413)), 'body_too_large');
  // With a cookie, saying nothing is not enough.
  const { headers } = await h.verify(h.browser(), await h.siws(h.browser(), newWallet())).expect(200);
  const cookie = headers['set-cookie'][0].split(';')[0];
  await h.api().delete('/api/me').set('Cookie', cookie).expect(403);
  await h.api().delete('/api/me').set('Cookie', cookie).set('Referer', `${ORIGIN}/you`).expect(200);
  assert.equal((await h.me(client)).user.handle, null);
});

test('with limits on, Better Auth counts in the database, without real addresses', async (t) => {
  const h = await harness(t, { rateLimits: true });
  const nonce = (ip) => h.api().post('/api/auth/siws/nonce').set('Origin', ORIGIN).set('X-Forwarded-For', ip)
    .set('X-Clipchain-Client', '203.0.113.99').send({});
  for (let i = 0; i < 30; i++) await nonce('198.51.100.7').expect(200);
  await nonce('198.51.100.7').expect(429);
  await nonce('198.51.100.8').expect(200);
  const stored = await h.rows('SELECT * FROM rate_limits');
  assert.equal(stored.length, 2);
  for (const { key } of stored) assert.match(key, /^fd[0-9a-f]{2}:/);
});

test('with limits on, one address can make only so many temporary accounts', async (t) => {
  const h = await harness(t, { rateLimits: true });
  const upload = (ip) => h.api().post('/api/uploads').set('X-Forwarded-For', ip).send({ contentType: 'video/mp4', size: 5 });
  for (let i = 0; i < 30; i++) await upload('198.51.100.7').expect(201);
  assert.equal(code(await upload('198.51.100.7').expect(429)), 'rate_limited');
  assert.equal((await h.rows('SELECT * FROM users')).length, 30);
});

test('logs carry no wallet address, email, code or link', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  const email = 'private@example.com';
  const wallet = newWallet();
  await h.signInEmail(client, email);
  await h.verify(client, await h.siws(client, wallet, { purpose: 'add-wallet' })).expect(200);
  await h.signInGoogle(h.browser(), { sub: 'x', email, verified: false });
  await client.post('/api/auth/revoke-sessions').set('Origin', 'https://evil.example').send({}).expect(403);
  await h.rows('DROP TABLE handoffs');
  await h.api().get('/api/handoffs/AAAAAAAAAAAAAAAAAAAAAA').expect(500);
  const all = h.logs.join('\n');
  assert.ok(h.logs.length > 0);
  for (const secret of [email, wallet.publicKey.toBase58(), h.codes.get(email), 'AAAAAAAAAAAAAAAAAAAAAA']) assert.ok(!all.includes(secret), secret);
});
