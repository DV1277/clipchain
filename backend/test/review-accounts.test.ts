// Accounts and requests: push addresses, the daily limits across a deleted
// account, what a sign-in signature can do, and what reaches the log.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'crypto';
import webpush from 'web-push';
import { isPushEndpoint } from '../src/notify/subscription.ts';
import { newWallet } from './helpers/app.ts';
import { code, createAuthHarness } from './helpers/auth.ts';

async function harness(t, options = {}) {
  const h = await createAuthHarness(options);
  t.after(() => h.close());
  return h;
}

// ---- push addresses -------------------------------------------------------------

// Each passes a check made with `new URL` alone, or reads differently to the
// library that sends.
const DISGUISED = [
  'https://internal.example;.push.apple.com/x',
  'https://127.0.0.1;x.push.apple.com/x',
  'https://localhost;.notify.windows.com/x',
  "https://internal.example'.push.apple.com/x",
  'https://internal.example{.push.services.mozilla.com/x',
  'https://fcm%2egoogleapis.com/x',
  'https://a_b.push.apple.com/x',
  'https://fcm.googleapis.com:443/x',
];
const REAL = [
  'https://fcm.googleapis.com/fcm/send/abc:APA91-_x',
  'https://android.googleapis.com/gcm/send/abc',
  'https://updates.push.services.mozilla.com/wpush/v2/gAAAA',
  'https://web.push.apple.com/QGuQ',
  'https://wns2-par02p.notify.windows.com/w/?token=BQYAAA%2bx',
];

test('a push address must be read the same way by the check and by the sender', () => {
  for (const endpoint of DISGUISED) assert.equal(isPushEndpoint(endpoint), false, endpoint);
  for (const endpoint of REAL) assert.equal(isPushEndpoint(endpoint), true, endpoint);
});

const VAPID = { ...webpush.generateVAPIDKeys(), subject: 'mailto:test@example.com' };

test('a disguised push address is refused, and one already stored is never sent to', async (t) => {
  const sent: string[] = [];
  const h = await harness(t, { tweak: (c) => { c.push = VAPID; }, appOptions: { pushSend: async (to) => { sent.push(to.endpoint); } } });
  const key = createECDH('prime256v1');
  key.generateKeys();
  const keys = { p256dh: key.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') };
  const client = h.browser();
  const { userId } = await h.signInWallet(client);
  for (const endpoint of DISGUISED) await client.post('/api/push').send({ endpoint, keys }).expect(400);

  // Rows stored before the rule, beside a good one.
  for (const endpoint of [...DISGUISED, REAL[0]]) {
    await h.db.query('INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)', [userId, endpoint, keys.p256dh, keys.auth]);
  }
  const id = await h.uploadWith(client);
  await client.post(`/api/clips/${id}/score`).send({ confirmed: true }).expect(202);
  await h.services().pipeline.idle();
  await h.services().notifier.drain();
  assert.deepEqual(sent, [REAL[0]]);
  assert.deepEqual((await h.rows('SELECT endpoint FROM push_subscriptions')).map((row) => row.endpoint), [REAL[0]]);
});

// ---- the daily limits -----------------------------------------------------------

const score = async (h, client) => {
  const id = await h.uploadWith(client);
  return client.post(`/api/clips/${id}/score`).send({ confirmed: true });
};
const drop = async (h, client) => {
  await h.services().pipeline.idle();
  await client.delete('/api/me').expect(200);
};

test('deleting a temporary account does not reset the limit before signing in', async (t) => {
  const h = await harness(t);
  for (let i = 0; i < 2; i++) {
    const client = h.browser();
    assert.equal((await score(h, client)).status, 202);
    await drop(h, client);
  }
  const third = await score(h, h.browser());
  assert.equal(third.status, 403);
  assert.equal(code(third), 'sign_in_required');
});

const WAYS: [string, (h, client) => Promise<unknown>][] = (() => {
  const wallet = newWallet();
  return [
    ['a wallet', (h, client) => h.signInWallet(client, wallet)],
    ['Google', (h, client) => h.signInGoogle(client, { sub: 'same', email: 'same@example.com' }).expect(200)],
    ['an email code', (h, client) => h.signInEmail(client, 'again@example.com')],
  ];
})();

for (const [way, signIn] of WAYS) {
  test(`deleting an account and signing in again with ${way} does not reset its daily limit`, async (t) => {
    const h = await harness(t, { tweak: (c) => { c.limits.clipsPerWalletPerDay = 2; } });
    for (let i = 0; i < 2; i++) {
      const client = h.browser();
      await signIn(h, client);
      assert.equal((await score(h, client)).status, 202);
      await drop(h, client);
    }
    const again = h.browser();
    await signIn(h, again);
    const res = await score(h, again);
    assert.equal(res.status, 429);
    assert.equal(code(res), 'daily_limit_reached');
    // Somebody else is not held back.
    const other = h.browser();
    await h.signInWallet(other);
    assert.equal((await score(h, other)).status, 202);
  });
}

test('a clip records who sent it only as hashes, which go after the limits', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  const { userId, wallet } = await h.signInWallet(client);
  await score(h, client);
  await drop(h, client);
  const [row] = await h.rows('SELECT submitter_keys, submitted_temporary FROM clips');
  assert.equal(row.submitted_temporary, false);
  assert.equal(row.submitter_keys.length, 2);
  assert.ok(row.submitter_keys.every((key) => /^[0-9a-f]{64}$/.test(key)));
  assert.ok(!JSON.stringify(row).includes(userId) && !JSON.stringify(row).includes(wallet.publicKey.toBase58()));
  h.advance(2 * 24 * 60 * 60 * 1000 + 1000);
  await h.services().runRetention();
  assert.equal((await h.rows('SELECT submitter_keys FROM clips'))[0].submitter_keys, null);
});

// ---- what a sign-in signature can do ----------------------------------------------

// The attack: a look-alike site has the victim sign a message made to sign in,
// and posts it with the attacker's own session.
test('a signature made to sign in cannot move a wallet or its account into another', async (t) => {
  const h = await harness(t);
  const victim = h.browser();
  const { userId: victimId, wallet } = await h.signInWallet(victim);
  await h.ownClip(victimId);
  const attacker = h.browser();
  const { userId: attackerId } = await h.signInWallet(attacker);

  for (const signer of [wallet, newWallet()]) {
    const res = await h.verify(attacker, await h.siws(attacker, signer));
    assert.equal(res.status, 410);
    assert.equal(res.body.joinToken, undefined);
  }
  assert.deepEqual((await h.rows('SELECT user_id FROM wallets WHERE address = $1', [wallet.publicKey.toBase58()])), [{ user_id: victimId }]);
  assert.equal((await h.rows('SELECT * FROM wallets WHERE user_id = $1', [attackerId])).length, 1);

  // Asked for as what it is, by the account it is added to, it works.
  const added = await h.verify(attacker, await h.siws(attacker, newWallet(), { purpose: 'add-wallet' })).expect(200);
  assert.deepEqual(added.body, { status: 'wallet_added', userId: attackerId });
  // Signed out, the same wallet still signs in.
  assert.equal((await h.signInWallet(h.browser(), wallet)).userId, victimId);
});

// ---- the log ------------------------------------------------------------------------

test('an error on a path with a wallet or a link code logs neither', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  const { wallet } = await h.signInWallet(client);
  const address = wallet.publicKey.toBase58();
  const secret = 'AbCdEfGhIjKlMnOpQrStUv';
  const down = () => { throw new Error('the database is down'); };

  const { transaction, query } = h.db;
  h.db.transaction = down;
  await client.delete(`/api/me/wallets/${address}`).expect(500);
  h.db.transaction = transaction;
  h.db.query = (sql, params) => (sql.includes('FROM handoffs') ? down() : query(sql, params));
  await h.api().get(`/api/Handoffs/${secret}`).expect(500);
  h.db.query = query;

  const log = h.logs.filter((line) => line.startsWith('[http]'));
  assert.equal(log.length, 2);
  assert.ok(!log.join('\n').includes(address), 'the wallet is in the log');
  assert.ok(!log.join('\n').includes(secret), 'the code is in the log');
});

