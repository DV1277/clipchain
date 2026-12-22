// Notifications: who is subscribed, what each event queues, and what is sent.
// Nothing leaves the machine: web-push's send is stood in for, after it has
// built the real encrypted request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'crypto';
import { execFileSync } from 'child_process';
import path from 'path';
import webpush from 'web-push';
import { createReview } from '../src/clips/review.ts';
import { newWallet, unique } from './helpers/app.ts';
import { createAuthHarness } from './helpers/auth.ts';

const VAPID = { ...webpush.generateVAPIDKeys(), subject: 'mailto:test@example.com' };

// What a browser's PushSubscription.toJSON() looks like.
function subscription(name: string, host = 'fcm.googleapis.com') {
  const key = createECDH('prime256v1');
  key.generateKeys();
  return { endpoint: `https://${host}/send/${name}`, keys: { p256dh: key.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') } };
}

async function harness(t, { keys = true } = {}) {
  const sent: { endpoint: string; message: any }[] = [];
  const answers = new Map<string, number>(); // endpoint -> the status it fails with
  const pushSend = async (to, payload, options) => {
    webpush.generateRequestDetails(to, payload, options); // throws if web-push would refuse it
    const status = answers.get(to.endpoint);
    if (status) throw Object.assign(new Error(`refused ${to.endpoint}`), { statusCode: status });
    sent.push({ endpoint: to.endpoint, message: JSON.parse(payload) });
  };
  const h = await createAuthHarness({ tweak: (c) => { if (keys) c.push = VAPID; }, appOptions: { pushSend } });
  t.after(() => h.close());

  const drain = () => h.services().notifier.drain();
  const subscribe = async (client, name: string, host?: string) => {
    const sub = subscription(name, host);
    await client.post('/api/push').send(sub).expect(201);
    return sub;
  };
  // A clip fed in through a browser, temporary account and all.
  async function feed(client, spec = {}) {
    const bytes = Buffer.from(JSON.stringify(unique(spec)));
    const { body } = await client.post('/api/uploads').send({ contentType: 'video/mp4', size: bytes.length }).expect(201);
    const id = body.clipId;
    await h.putPart(body.parts[0], bytes).expect(200);
    await client.post(`/api/uploads/${id}/complete`).expect(200);
    await client.post(`/api/clips/${id}/score`).send({ confirmed: true }).expect(202);
    await h.services().pipeline.idle();
    return id;
  }
  const outbox = () => h.rows('SELECT clip_id, kind, done_at IS NOT NULL AS done FROM notification_outbox ORDER BY id');
  const subscribers = () => h.rows('SELECT user_id, endpoint, last_ok_at FROM push_subscriptions ORDER BY id');
  const userOf = async (id: string) => (await h.rows('SELECT user_id FROM clips WHERE id = $1', [id]))[0].user_id;
  const review = () => createReview({
    db: h.db, storage: h.storage, config: h.config, clock: h.clock,
    matcher: { similarity: h.analyzer.similarity, threshold: h.analyzer.NEAR_DUPLICATE_THRESHOLD },
  });
  return Object.assign(h, { sent, answers, drain, subscribe, feedClip: feed, outbox, subscribers, userOf, review });
}

test('without keys, notifications are off and nothing is sent', async (t) => {
  const h = await harness(t, { keys: false });
  assert.equal((await h.api().get('/api/config').expect(200)).body.push, null);
  const client = h.browser();
  await h.feedClip(client);
  const res = await client.post('/api/push').send(subscription('a')).expect(503);
  assert.equal(res.body.error.code, 'push_off');
  assert.equal(h.services().notifier.enabled, false);
  assert.equal(await h.drain(), 0);
  assert.equal(h.sent.length, 0);
});

test('keys must be set together', () => {
  const load = (env) => execFileSync(process.execPath, ['-e', "await import('./src/config.ts')", '--input-type=module'], {
    cwd: path.join(import.meta.dirname, '..'), stdio: 'pipe',
    env: { PATH: process.env.PATH, VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '', VAPID_SUBJECT: '', ...env },
  });
  assert.throws(() => load({ VAPID_PUBLIC_KEY: VAPID.publicKey }), /together/);
  load({ VAPID_PUBLIC_KEY: VAPID.publicKey, VAPID_PRIVATE_KEY: VAPID.privateKey, VAPID_SUBJECT: VAPID.subject });
});

test('a temporary account subscribes, once per browser, and unsubscribes', async (t) => {
  const h = await harness(t);
  assert.deepEqual((await h.api().get('/api/config').expect(200)).body.push, { publicKey: VAPID.publicKey });
  const client = h.browser();
  await client.post('/api/push').send(subscription('early')).expect(401);
  await h.feedClip(client);

  const sub = await h.subscribe(client, 'one');
  await client.post('/api/push').send(sub).expect(201);
  assert.equal((await h.subscribers()).length, 1);
  for (const host of ['web.push.apple.com', 'updates.push.services.mozilla.com', 'wns2-by3p.notify.windows.com']) await h.subscribe(client, host, host);
  assert.equal((await h.subscribers()).length, 4);

  // Only real push services: the server makes requests to this address.
  for (const endpoint of [
    'http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x',
    'https://fcm.googleapis.com:8443/x', 'https://user@fcm.googleapis.com/x', 'https://push.apple.com.evil.example/x', 'nonsense', 7,
  ]) await client.post('/api/push').send({ ...sub, endpoint }).expect(400);
  await client.post('/api/push').send({ endpoint: sub.endpoint }).expect(400);
  await client.post('/api/push').send({ ...sub, keys: { p256dh: 'short', auth: sub.keys.auth } }).expect(400);
  await client.post('/api/push').set('Origin', 'https://evil.example').send(sub).expect(403);

  // Another account cannot remove it.
  const other = h.browser();
  await h.feedClip(other);
  await other.delete('/api/push').send({ endpoint: sub.endpoint }).expect(200);
  assert.equal((await h.subscribers()).length, 4);
  await client.delete('/api/push').send({ endpoint: sub.endpoint }).expect(200);
  assert.equal((await h.subscribers()).length, 3);
});

test('one account keeps at most ten browsers, newest first', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  await h.signInWallet(client);
  for (let i = 0; i < 12; i++) { h.advance(1000); await h.subscribe(client, `n${i}`); }
  const kept = (await h.subscribers()).map((row) => row.endpoint.split('/').at(-1));
  assert.equal(kept.length, 10);
  assert.ok(!kept.includes('n0') && !kept.includes('n1') && kept.includes('n11'));
});

test('the three switches start on and are changed one at a time', async (t) => {
  const h = await harness(t);
  await h.api().get('/api/push').expect(401);
  const client = h.browser();
  await h.signInWallet(client);
  assert.deepEqual((await client.get('/api/push').expect(200)).body, { scoreReady: true, decided: true, bountySent: true });
  assert.deepEqual((await client.patch('/api/push').send({ decided: false }).expect(200)).body, { scoreReady: true, decided: false, bountySent: true });
  assert.deepEqual((await client.patch('/api/push').send({ bountySent: false, decided: true }).expect(200)).body, { scoreReady: true, decided: true, bountySent: false });
  for (const bad of [{}, { decided: 'no' }, { other: true }]) await client.patch('/api/push').send(bad).expect(400);
});

test('each way a clip finishes queues one notice, and it is sent to the owner', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  await h.signInWallet(client);
  const sub = await h.subscribe(client, 'mine');

  const scored = await h.feedClip(client, { scoreX10: 80 });
  const low = await h.feedClip(client, { scoreX10: 14 });
  const held = await h.feedClip(client, { outcome: 'needs_review' });
  const unreadable = await h.feedClip(client, { outcome: 'unscorable' });
  const broke = await h.feedClip(client, { crash: true });
  assert.deepEqual((await h.outbox()).map((row) => [row.clip_id, row.kind]), [scored, low, held, unreadable, broke].map((id) => [id, 'score_ready']));

  assert.equal(await h.drain(), 5);
  assert.equal(h.sent.length, 5);
  assert.ok(h.sent.every((s) => s.endpoint === sub.endpoint));
  const by = (id) => h.sent.find((s) => s.message.url === `/clip/${id}`).message;
  assert.equal(by(scored).title, '8.0 Rare');
  assert.match(by(scored).body, /bounty to claim/);
  assert.equal(by(low).title, '1.4 Common');
  assert.match(by(low).body, /No bounty/);
  assert.equal(by(held).title, 'A person is checking it');
  assert.equal(by(unreadable).title, 'Couldn’t read it');
  assert.equal(by(broke).title, 'We broke');
  // The number on the icon: bounties waiting to be claimed.
  assert.equal(by(scored).badge, 1);
  assert.ok((await h.subscribers())[0].last_ok_at);
  assert.equal(await h.drain(), 0);
  assert.equal(h.sent.length, 5);
});

test('a person’s decision queues a notice, whichever way it goes', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  await h.signInWallet(client);
  await h.subscribe(client, 'mine');
  const yes = await h.feedClip(client, { outcome: 'needs_review' });
  const no = await h.feedClip(client, { outcome: 'needs_review' });
  await h.drain();
  h.sent.length = 0;

  await h.review().approve(yes, '8.0');
  await h.review().reject(no, 'This is a screen recording.');
  assert.deepEqual((await h.outbox()).filter((row) => row.kind === 'decided').map((row) => row.clip_id), [yes, no]);
  await h.drain();
  assert.deepEqual(h.sent.map((s) => [s.message.title, s.message.body]), [
    ['A person decided', 'Your clip got 8.0, Rare.'],
    ['A person decided', 'Your clip was not accepted. Open it to see why.'],
  ]);
  // A decision that is refused queues nothing.
  await assert.rejects(h.review().approve(yes, '9'), { code: 'not_in_review' });
  assert.equal((await h.outbox()).length, 4);
});

test('a confirmed bounty queues a notice, once', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  const { userId, wallet } = await h.signInWallet(client);
  await h.subscribe(client, 'mine');
  const clip = await h.ownClip(userId, { scoreX10: 80 });
  await h.db.query('DELETE FROM notification_outbox');

  h.driver.onSubmit = 'pending';
  const address = wallet.publicKey.toBase58();
  const claimed = await client.post(`/api/clips/${clip.id}/claim`).send({ walletAddress: address }).expect(200);
  assert.equal(claimed.body.claim.status, 'pending');
  assert.equal((await h.outbox()).length, 0);

  h.driver.states.set(claimed.body.claim.signature, 'confirmed');
  await h.services().claims.settlePending();
  await h.services().claims.settlePending();
  assert.deepEqual((await h.outbox()).map((row) => [row.clip_id, row.kind]), [[clip.id, 'bounty_sent']]);
  await h.drain();
  assert.deepEqual(h.sent.map((s) => [s.message.title, s.message.body, s.message.badge]), [
    ['Bounty sent', '0.064 test SOL is in your wallet. No cash value.', 0],
  ]);
});

test('a dead subscription is removed, and a passing failure is tried again', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  await h.signInWallet(client);
  const gone = await h.subscribe(client, 'gone');
  const missing = await h.subscribe(client, 'missing');
  const fine = await h.subscribe(client, 'fine');
  h.answers.set(gone.endpoint, 410).set(missing.endpoint, 404);
  await h.feedClip(client, { scoreX10: 80 });
  await h.drain();
  assert.deepEqual((await h.subscribers()).map((row) => row.endpoint), [fine.endpoint]);
  assert.equal(h.sent.length, 1);

  // The push service is down: it waits a minute, three times in all.
  h.sent.length = 0;
  h.answers.set(fine.endpoint, 503);
  await h.feedClip(client, { scoreX10: 70 });
  assert.equal(await h.drain(), 0);
  assert.equal((await h.outbox()).at(-1).done, false);
  h.advance(61_000);
  h.answers.delete(fine.endpoint);
  assert.equal(await h.drain(), 1);
  assert.equal(h.sent.length, 1);

  h.answers.set(fine.endpoint, 503);
  await h.feedClip(client, { scoreX10: 75 });
  for (let i = 0; i < 3; i++) { await h.drain(); h.advance(61_000); }
  assert.equal((await h.outbox()).at(-1).done, true);
  assert.equal((await h.subscribers()).length, 1);
});

test('nothing is sent when its switch is off, or when the news is a day old', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  await h.signInWallet(client);
  await h.subscribe(client, 'mine');
  await client.patch('/api/push').send({ scoreReady: false }).expect(200);
  const held = await h.feedClip(client, { outcome: 'needs_review' });
  await h.drain();
  assert.equal(h.sent.length, 0);
  assert.equal((await h.outbox())[0].done, true);

  await client.patch('/api/push').send({ scoreReady: true, decided: false }).expect(200);
  await h.review().approve(held, '9');
  await h.drain();
  assert.equal(h.sent.length, 0);

  await h.feedClip(client, { scoreX10: 80 });
  h.advance(25 * 60 * 60 * 1000);
  await h.drain();
  assert.equal(h.sent.length, 0);
});

test('a deleted clip is not reported', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  await h.signInWallet(client);
  await h.subscribe(client, 'mine');
  const id = await h.feedClip(client, { scoreX10: 80 });
  await client.delete(`/api/clips/${id}`).expect(200);
  await h.drain();
  assert.equal(h.sent.length, 0);
});

test('signing in moves the browser and the switches with the clips', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  const clip = await h.feedClip(client, { scoreX10: 80 });
  const temporary = await h.userOf(clip);
  await h.subscribe(client, 'phone');
  await client.patch('/api/push').send({ decided: false }).expect(200);

  const { userId } = await h.signInWallet(client);
  assert.notEqual(userId, temporary);
  assert.equal(await h.userOf(clip), userId);
  assert.deepEqual((await h.subscribers()).map((row) => row.user_id), [userId]);
  assert.equal((await client.get('/api/push').expect(200)).body.decided, false);
  // Queued before signing in, sent to the account that has the clip now.
  await h.drain();
  assert.equal(h.sent.length, 1);
});

test('joining accounts moves browsers, and deleting an account removes them', async (t) => {
  const h = await harness(t);
  const wallet = newWallet();
  const first = h.browser();
  const { userId: old } = await h.signInWallet(first, wallet);
  await h.ownClip(old);
  await h.subscribe(first, 'old-phone');
  await first.patch('/api/push').send({ bountySent: false }).expect(200);

  const second = h.browser();
  const { userId } = await h.signInWallet(second);
  await h.subscribe(second, 'new-phone');
  const attach = await second.post('/api/me/wallets').send(await h.siws(second, wallet, { purpose: 'add-wallet' })).expect(200);
  assert.equal(attach.body.status, 'join_needed');
  await second.post('/api/me/wallets/join').send({ joinToken: attach.body.joinToken }).expect(200);
  assert.deepEqual((await h.subscribers()).map((row) => row.user_id), [userId, userId]);
  assert.equal((await second.get('/api/push').expect(200)).body.bountySent, false);

  await second.delete('/api/me').expect(200);
  assert.deepEqual(await h.subscribers(), []);
  assert.deepEqual(await h.rows('SELECT * FROM push_settings'), []);
});
