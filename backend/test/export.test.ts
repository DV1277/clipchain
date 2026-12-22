// GET /api/me/export: the signed-in account's data, and nobody else's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newWallet, unique } from './helpers/app.ts';
import { code, createAuthHarness } from './helpers/auth.ts';

async function harness(t, options = {}) {
  const h = await createAuthHarness(options);
  t.after(() => h.close());
  return h;
}

const download = async (client) => (await client.get('/api/me/export').expect(200)).body;

// A signed-in wallet account with a handle, one paid clip and feedback on it.
async function person(h, handle: string) {
  const client = h.browser();
  const { userId, wallet } = await h.signInWallet(client);
  await client.patch('/api/me').send({ handle }).expect(200);
  const clip = await h.ownClip(userId);
  await client.patch(`/api/clips/${clip.id}`).send({ title: `Storm by ${handle}` }).expect(200);
  const address = wallet.publicKey.toBase58();
  await client.post(`/api/clips/${clip.id}/claim`).send({ walletAddress: address }).expect(200);
  await client.post('/api/feedback').send({ clipId: clip.id, scoreFeltRight: 'about_right' }).expect(201);
  return { client, userId, wallet, address, clip, handle };
}

test('export is a file holding the account, wallets, clips, claims and feedback', async (t) => {
  const h = await harness(t);
  const ana = await person(h, 'ana_storm');
  await h.rows('UPDATE clips SET trim_start = 1.5, trim_end = 9 WHERE id = $1', [ana.clip.id]);
  const res = await ana.client.get('/api/me/export').expect(200);
  assert.equal(res.headers['content-disposition'], 'attachment; filename="clipchain-data.json"');
  assert.match(res.headers['content-type'], /^application\/json/);
  assert.equal(res.headers['cache-control'], 'private, no-store');

  const data = res.body;
  assert.deepEqual(Object.keys(data), ['exportedAt', 'account', 'wallets', 'clips', 'feedback', 'shares', 'calls', 'notIncluded']);
  assert.equal(data.account.handle, 'ana_storm');
  assert.ok(Date.parse(data.account.createdAt));
  assert.equal(data.account.email, null);
  assert.deepEqual(data.account.signInMethods, [{ kind: 'wallet', label: `${ana.address.slice(0, 4)}…${ana.address.slice(-4)}` }]);
  assert.deepEqual(data.wallets.map((w) => [w.address, w.isPrimary]), [[ana.address, true]]);
  const [clip] = data.clips;
  assert.equal(data.clips.length, 1);
  assert.deepEqual([clip.id, clip.title, clip.score, clip.status, clip.trim, clip.deletedAt],
    [ana.clip.id, 'Storm by ana_storm', 9, 'scored', { start: 1.5, end: 9 }, null]);
  assert.ok(Date.parse(clip.createdAt));
  assert.equal(clip.receipt.scoringVersion, 'test');
  assert.deepEqual([clip.claim.status, clip.claim.walletAddress, clip.claim.explorerUrl],
    ['confirmed', ana.address, 'https://explorer.solana.com/tx/sig-1?cluster=devnet']);
  assert.deepEqual(data.feedback.map((f) => [f.clipId, f.scoreFeltRight]), [[ana.clip.id, 'about_right']]);
  assert.match(data.notIncluded.join(' '), /30 days.*Fingerprints/s);
});

test('export holds no secrets and no fingerprints', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  await h.signInGoogle(client, { sub: 'google-subject-1', email: 'ana@example.com' }).expect(200);
  const { user } = await h.me(client);
  const clip = await h.ownClip(user.id);
  const data = await download(client);
  assert.deepEqual([data.account.email, data.account.name], ['ana@example.com', 'Test']);
  assert.deepEqual(data.account.signInMethods, [{ kind: 'google', label: 'Google' }, { kind: 'email', label: 'ana@example.com' }]);

  const text = JSON.stringify(data);
  const [row] = await h.rows('SELECT * FROM clips WHERE id = $1', [clip.id]);
  const [session] = await h.rows('SELECT * FROM sessions WHERE user_id = $1', [user.id]);
  const [account] = await h.rows('SELECT * FROM accounts WHERE user_id = $1', [user.id]);
  const secrets = [
    row.sha256, row.storage_key, ...row.frame_hashes, row.upload_key, row.source_key, row.ip_hash,
    session.token, session.id, account.id, account.account_id, account.id_token, account.access_token,
  ].filter(Boolean);
  assert.ok(secrets.length >= 8);
  for (const secret of secrets) assert.ok(!text.includes(secret), secret);
});

test('another account\'s data never appears in your export', async (t) => {
  const h = await harness(t);
  const ana = await person(h, 'ana_storm');
  const ben = await person(h, 'ben_owl');
  // Ben comments on Ana's clip, which anyone with its link can do.
  await ben.client.post('/api/feedback')
    .send({ clipId: ana.clip.id, scoreFeltRight: 'too_high', comment: 'ben was here, ben@example.com' }).expect(201);

  for (const [mine, theirs] of [[ana, ben], [ben, ana]]) {
    const data = await download(mine.client);
    assert.deepEqual(data.clips.map((c) => c.id), [mine.clip.id]);
    assert.deepEqual(data.wallets.map((w) => w.address), [mine.address]);
    assert.ok(data.feedback.every((f) => f.clipId === mine.clip.id));
    const text = JSON.stringify(data);
    for (const other of [theirs.userId, theirs.address, theirs.clip.id, theirs.handle, 'ben@example.com', 'ben was here']) {
      assert.ok(!text.includes(other), `${mine.handle} can see ${other}`);
    }
  }
  // Nothing in the address chooses whose data comes back.
  const asked = await ben.client.get(`/api/me/export?userId=${ana.userId}`).expect(200);
  assert.equal(asked.body.account.handle, 'ben_owl');
});

test('a deleted clip is listed empty, with its payment', async (t) => {
  const h = await harness(t);
  const ana = await person(h, 'ana_storm');
  await ana.client.delete(`/api/clips/${ana.clip.id}`).expect(200);
  const { clips, feedback } = await download(ana.client);
  const [clip] = clips;
  assert.deepEqual([clip.id, clip.title, clip.score, clip.receipt], [ana.clip.id, null, null, null]);
  assert.ok(Date.parse(clip.deletedAt) && Date.parse(clip.videoDeletedAt));
  assert.equal(clip.claim.status, 'confirmed');
  assert.deepEqual(feedback, []);
});

test('export needs an account: not signed out, and not a temporary one', async (t) => {
  const h = await harness(t);
  assert.equal(code(await h.api().get('/api/me/export').expect(401)), 'not_signed_in');
  const temporary = h.browser();
  await h.uploadWith(temporary);
  assert.equal(code(await temporary.get('/api/me/export').expect(403)), 'sign_in_required');
});

test('export is rate limited', async (t) => {
  const h = await harness(t, { rateLimits: true });
  const client = h.browser();
  await h.signInWallet(client);
  await h.submit(unique(), newWallet());
  for (let i = 0; i < 10; i++) await client.get('/api/me/export').expect(200);
  assert.equal(code(await client.get('/api/me/export').expect(429)), 'rate_limited');
});
