import test from 'node:test';
import assert from 'node:assert/strict';
import { newWallet } from './helpers/app.ts';
import { code, createAuthHarness } from './helpers/auth.ts';

const TEN_MINUTES = 10 * 60 * 1000;

async function harness(t, options = {}) {
  const h = await createAuthHarness(options);
  t.after(() => h.close());
  return h;
}

// A signed-in person with a wallet and one claimable clip.
async function claimant(h) {
  const client = h.browser();
  const { userId, wallet } = await h.signInWallet(client);
  const clip = await h.ownClip(userId);
  return { client, userId, wallet, address: wallet.publicKey.toBase58(), clip };
}

const claim = (client, clipId, walletAddress) => client.post(`/api/clips/${clipId}/claim`).send({ walletAddress });
const claims = (h) => h.rows('SELECT * FROM claims');

// What a wallet app does with a link: no cookie, only a signature.
async function redeem(h, codeValue, wallet, { message = null, signer = wallet } = {}) {
  const shown = message ?? (await h.api().get(`/api/handoffs/${codeValue}`).expect(200)).body.message;
  return h.api().post(`/api/handoffs/${codeValue}/claim`)
    .send({ walletAddress: wallet.publicKey.toBase58(), message: shown, signature: h.sign(shown, signer) });
}

test('claims to a verified wallet with one request', async (t) => {
  const h = await harness(t);
  const { client, address, clip } = await claimant(h);
  const { body } = await claim(client, clip.id, address).expect(200);
  assert.deepEqual([body.claim.status, body.claim.walletAddress, body.claim.lamports], ['confirmed', address, 81_000_000]);
  assert.equal(h.driver.landed.length, 1);
  assert.equal(h.driver.landed[0].recipient, address);
  assert.equal(code(await claim(client, clip.id, address).expect(409)), 'already_claimed');
});

test('claiming needs an account and a wallet verified on it', async (t) => {
  const h = await harness(t);
  const { client, userId, clip } = await claimant(h);
  assert.equal(code(await claim(client, clip.id, newWallet().publicKey.toBase58()).expect(403)), 'wallet_not_verified');
  // Another account's verified wallet is not verified on this one.
  const other = h.browser();
  const { wallet: theirs } = await h.signInWallet(other);
  assert.equal(code(await claim(client, clip.id, theirs.publicKey.toBase58()).expect(403)), 'wallet_not_verified');
  assert.equal(code(await claim(h.api(), clip.id, theirs.publicKey.toBase58()).expect(401)), 'not_signed_in');

  const temporary = h.browser();
  await h.uploadWith(temporary);
  await h.rows('UPDATE clips SET user_id = $2 WHERE id = $1', [clip.id, (await h.me(temporary)).user.id]);
  assert.equal(code(await claim(temporary, clip.id, theirs.publicKey.toBase58()).expect(403)), 'sign_in_required');
  await h.rows('UPDATE clips SET user_id = $2 WHERE id = $1', [clip.id, userId]);
  assert.equal(h.driver.prepared.length, 0);
});

test('another account cannot see, claim, rename, delete or make a link for your clip', async (t) => {
  const h = await harness(t);
  const { client, clip } = await claimant(h);
  const thief = h.browser();
  const { wallet } = await h.signInWallet(thief);
  const list = async (who) => (await who.get('/api/clips').expect(200)).body.clips.map((c) => c.id);
  assert.deepEqual(await list(thief), []);
  assert.deepEqual(await list(client), [clip.id]);
  assert.equal(code(await claim(thief, clip.id, wallet.publicKey.toBase58()).expect(404)), 'not_found');
  await thief.patch(`/api/clips/${clip.id}`).send({ title: 'Mine now' }).expect(404);
  await thief.delete(`/api/clips/${clip.id}`).expect(404);
  assert.equal(code(await thief.post('/api/handoffs').send({ clipId: clip.id }).expect(404)), 'not_found');
  for (const signedOut of [h.api().get('/api/clips'), h.api().patch(`/api/clips/${clip.id}`).send({ title: 'x' }),
    h.api().delete(`/api/clips/${clip.id}`), h.api().post('/api/handoffs').send({ clipId: clip.id })]) {
    await signedOut.expect(401);
  }
  const [row] = await h.rows('SELECT * FROM clips WHERE id = $1', [clip.id]);
  assert.deepEqual([row.title, row.deleted_at], ['Lightning', null]);
  assert.equal(h.driver.prepared.length, 0);
});

test('50 claim requests at once pay once', async (t) => {
  const h = await harness(t);
  const { client, userId, address, clip } = await claimant(h);
  const second = newWallet();
  await client.post('/api/me/wallets').send(await h.siws(client, second, { purpose: 'add-wallet' })).expect(200);
  // Half name one wallet and half the other.
  const results = await Promise.all(Array.from({ length: 50 }, (_, i) => claim(client, clip.id, i % 2 ? address : second.publicKey.toBase58())));
  assert.equal(h.driver.landed.length, 1);
  const [row, ...more] = await claims(h);
  assert.equal(more.length, 0);
  assert.equal(row.status, 'confirmed');
  assert.equal(h.driver.landed[0].recipient, row.wallet_address);
  assert.equal(h.driver.landed[0].signature, row.signature);
  for (const res of results) {
    if (res.status === 200) assert.equal(res.body.claim.walletAddress, row.wallet_address);
    else assert.equal(code(res), 'already_claimed');
  }
  assert.ok(userId);
});

test('a failed payment can be retried to another wallet, and the record follows it', async (t) => {
  const h = await harness(t);
  const { client, address, clip } = await claimant(h);
  const second = newWallet();
  await client.post('/api/me/wallets').send(await h.siws(client, second, { purpose: 'add-wallet' })).expect(200);
  h.driver.prepareError = new Error('rpc down');
  assert.equal(code(await claim(client, clip.id, address).expect(503)), 'payout_unavailable');
  h.driver.prepareError = null;
  const { body } = await claim(client, clip.id, second.publicKey.toBase58()).expect(200);
  assert.equal(body.claim.walletAddress, second.publicKey.toBase58());
  assert.equal((await claims(h))[0].wallet_address, second.publicKey.toBase58());
  assert.equal(h.driver.landed[0].recipient, second.publicKey.toBase58());
});

test('a request for another wallet waits for an unfinished one', async (t) => {
  const h = await harness(t);
  const { client, address, clip } = await claimant(h);
  const second = newWallet().publicKey.toBase58();
  await h.rows('INSERT INTO wallets (address, user_id, verified_at) SELECT $1, user_id, now() FROM wallets LIMIT 1', [second]);
  const { prepare } = h.driver;
  let arrived;
  const reached = new Promise<void>((resolve) => { arrived = resolve; });
  let release;
  h.driver.prepare = async (payment) => {
    arrived();
    await new Promise<void>((resolve) => { release = resolve; });
    return prepare(payment);
  };
  const first = claim(client, clip.id, address).then((res) => res);
  await reached;
  const { body } = await claim(client, clip.id, second).expect(200);
  assert.deepEqual([body.claim.status, body.claim.walletAddress], ['pending', address]);

  // Given up after two minutes and taken for the other wallet: the slow first
  // request must not record its transfer against it.
  h.advance(3 * 60 * 1000);
  await h.services().claims.settlePending();
  h.driver.prepare = prepare;
  await claim(client, clip.id, second).expect(200);
  release();
  await first;
  assert.equal(h.driver.landed.length, 1);
  assert.equal(h.driver.landed[0].recipient, second);
  assert.equal((await claims(h))[0].wallet_address, second);
});

test('demo, unpaid and unscored clips cannot be claimed', async (t) => {
  const h = await harness(t);
  const { client, userId, address } = await claimant(h);
  const low = await h.ownClip(userId, { scoreX10: 40 });
  assert.equal(code(await claim(client, low.id, address).expect(422)), 'not_eligible');
  const demo = await h.submit({ n: 'demo' }, null);
  await h.rows('UPDATE clips SET user_id = $2 WHERE id = $1', [demo.id, userId]);
  assert.equal(code(await claim(client, demo.id, address).expect(422)), 'not_eligible');
  assert.equal(h.driver.prepared.length, 0);
});

// ---- one-time links -----------------------------------------------------------

test('a link pays the wallet that signs, once', async (t) => {
  const h = await harness(t);
  const { client, clip } = await claimant(h);
  const res = await client.post('/api/handoffs').send({ clipId: clip.id }).expect(201);
  const { code: link, url, expiresAt } = res.body;
  assert.equal(url, `http://localhost:3000/claim/${link}`);
  assert.ok(Date.parse(expiresAt) - Date.now() <= TEN_MINUTES);
  // Only a hash is stored.
  assert.ok(!JSON.stringify(await h.rows('SELECT * FROM handoffs')).includes(link));

  const { body: shown } = await h.api().get(`/api/handoffs/${link}`).expect(200);
  assert.deepEqual(shown.clip, { id: clip.id, title: 'Lightning', score: 9 });
  assert.equal(shown.sol, 0.081);
  for (const part of ['Clipchain', clip.id, '0.081 SOL', 'devnet']) assert.ok(shown.message.includes(part), part);

  const phone = newWallet();
  const paid = await redeem(h, link, phone);
  assert.equal(paid.status, 200);
  assert.equal(paid.body.claim.walletAddress, phone.publicKey.toBase58());
  // It signs nobody in and adds no wallet to the account.
  assert.equal(paid.headers['set-cookie'], undefined);
  assert.equal((await h.me(client)).wallets.length, 1);
  assert.equal((await h.rows('SELECT wallet_address FROM handoffs'))[0].wallet_address, phone.publicKey.toBase58());

  assert.equal(code(await h.api().get(`/api/handoffs/${link}`).expect(410)), 'handoff_used');
  const again = await redeem(h, link, newWallet(), { message: shown.message });
  assert.equal(code(again), 'handoff_used');
  assert.equal(h.driver.landed.length, 1);
});

test('a link expires, is replaced by a newer one, and needs the right signature', async (t) => {
  const h = await harness(t);
  const { client, clip } = await claimant(h);
  const make = async () => (await client.post('/api/handoffs').send({ clipId: clip.id }).expect(201)).body.code;
  const old = await make();
  const { body: shown } = await h.api().get(`/api/handoffs/${old}`).expect(200);
  h.advance(TEN_MINUTES + 1);
  assert.equal(code(await h.api().get(`/api/handoffs/${old}`).expect(410)), 'handoff_expired');
  assert.equal(code(await redeem(h, old, newWallet(), { message: shown.message })), 'handoff_expired');

  const first = await make();
  const second = await make();
  assert.equal(code(await h.api().get(`/api/handoffs/${first}`).expect(404)), 'handoff_not_found');
  await h.api().get('/api/handoffs/not-a-code').expect(404);

  assert.equal(code(await redeem(h, second, newWallet(), { signer: newWallet() })), 'bad_signature');
  assert.equal(code(await redeem(h, second, newWallet(), { message: shown.message })), 'invalid_message');
  assert.equal(h.driver.prepared.length, 0);
  // None of that used it up.
  assert.equal((await redeem(h, second, newWallet())).status, 200);
});

test('parallel uses of one link, and a forwarded link, can only pay that bounty once', async (t) => {
  const h = await harness(t);
  const { client, userId, clip } = await claimant(h);
  const other = await h.ownClip(userId);
  const { body: { code: link } } = await client.post('/api/handoffs').send({ clipId: clip.id }).expect(201);
  const { body: shown } = await h.api().get(`/api/handoffs/${link}`).expect(200);
  const results = await Promise.all(Array.from({ length: 8 }, () => redeem(h, link, newWallet(), { message: shown.message })));
  assert.equal(h.driver.landed.length, 1);
  assert.equal(results.filter((res) => res.status === 200).length, 1);
  // The link says nothing about, and does nothing for, the owner's other clip.
  assert.deepEqual((await h.rows('SELECT clip_id FROM claims')).map((r) => r.clip_id), [clip.id]);
  assert.ok(!(await h.api().get(`/api/clips/${other.id}`).expect(200)).body.claim);
});

test('a temporary account can make a link for its clip; the link dies with the clip', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  const bytes = await h.uploadWith(client);
  assert.ok(bytes);
  const userId = (await h.me(client)).user.id;
  const clip = await h.ownClip(userId);
  const { body: { code: link } } = await client.post('/api/handoffs').send({ clipId: clip.id }).expect(201);

  // Signing in moves the clip, and the link with it.
  await h.signInWallet(client);
  await h.api().get(`/api/handoffs/${link}`).expect(200);
  await client.delete(`/api/clips/${clip.id}`).expect(200);
  await h.api().get(`/api/handoffs/${link}`).expect(404);
});

// ---- your chain -----------------------------------------------------------------

test('your chain: newest first, pages, the to-claim filter and the unclaimed total', async (t) => {
  const h = await harness(t);
  const { client, userId, address, clip } = await claimant(h);
  const made = [clip];
  for (const scoreX10 of [40, 90, 90, 90]) made.push(await h.ownClip(userId, { scoreX10 }));
  // Three share one instant, to exercise the tie on id.
  await h.rows(`UPDATE clips SET created_at = '2026-01-01T00:00:00.123456Z' WHERE id = ANY($1::uuid[])`, [made.slice(1, 4).map((c) => c.id)]);
  await claim(client, clip.id, address).expect(200);
  await h.uploadWith(client); // never submitted: not on the chain
  await h.rows(`UPDATE clips SET user_id = $1 WHERE status = 'awaiting_upload'`, [userId]);

  const seen = [];
  let cursor = null;
  do {
    const { body } = await client.get(`/api/clips?limit=2${cursor ? `&cursor=${cursor}` : ''}`).expect(200);
    seen.push(...body.clips);
    cursor = body.nextCursor;
    assert.deepEqual(body.unclaimed, { count: 3, lamports: 243_000_000, sol: 0.243 });
  } while (cursor);
  assert.equal(seen.length, 5);
  assert.equal(new Set(seen.map((c) => c.id)).size, 5);
  const times = seen.map((c) => c.createdAt);
  assert.deepEqual(times, [...times].sort().reverse());
  assert.equal(seen.find((c) => c.id === clip.id).claim.status, 'confirmed');
  assert.equal(seen.find((c) => c.id === made[2].id).payout.eligible, true);

  const { body: waiting } = await client.get('/api/clips?filter=to_claim').expect(200);
  assert.deepEqual(waiting.clips.map((c) => c.id).sort(), [made[2].id, made[3].id, made[4].id].sort());
  for (const bad of ['cursor=abc', 'limit=0', 'limit=999', 'filter=all2']) await client.get(`/api/clips?${bad}`).expect(400);
});

test('rename marks the title as the owner\'s; delete removes the video and keeps the fingerprint', async (t) => {
  const h = await harness(t);
  const { client, address, clip } = await claimant(h);
  const { body } = await client.patch(`/api/clips/${clip.id}`).send({ title: '  Big\nstorm  ' }).expect(200);
  assert.deepEqual([body.clip.title, body.clip.titleSource], ['Big storm', 'owner']);
  await client.patch(`/api/clips/${clip.id}`).send({ title: '' }).expect(400);

  const [{ storage_key: key }] = await h.rows('SELECT storage_key FROM clips WHERE id = $1', [clip.id]);
  assert.ok(await h.storage.head(key));
  assert.deepEqual((await client.delete(`/api/clips/${clip.id}`).expect(200)).body, { deleted: true });
  assert.equal(await h.storage.head(key), null);
  const [row] = await h.rows('SELECT * FROM clips WHERE id = $1', [clip.id]);
  assert.deepEqual([row.title, row.receipt, row.sha256], [null, null, clip.sha256]);

  await client.delete(`/api/clips/${clip.id}`).expect(404);
  await h.api().get(`/api/clips/${clip.id}`).expect(404);
  await claim(client, clip.id, address).expect(404);
  assert.deepEqual((await client.get('/api/clips').expect(200)).body.clips, []);
  assert.equal(h.driver.prepared.length, 0);
});

test('deleting a clip while it is being scored stops it', async (t) => {
  const h = await harness(t);
  const { client, userId } = await claimant(h);
  let release;
  h.analyzer.gate = new Promise<void>((resolve) => { release = resolve; });
  const id = await h.upload({ n: 'slow' });
  await h.process(id, newWallet()).expect(202);
  await h.rows('UPDATE clips SET user_id = $2 WHERE id = $1', [id, userId]);
  await client.delete(`/api/clips/${id}`).expect(200);
  release();
  await h.services().pipeline.idle();
  const [row] = await h.rows('SELECT * FROM clips WHERE id = $1', [id]);
  assert.deepEqual([row.status, row.score_x10, row.receipt, row.title], ['error', null, null, null]);
});

test('a clip sent in earlier with a wallet is claimed after that wallet signs in', async (t) => {
  const h = await harness(t);
  const wallet = newWallet();
  const address = wallet.publicKey.toBase58();
  const clip = await h.submit({ n: 'legacy' }, wallet);
  const client = h.browser();
  assert.equal(code(await claim(client, clip.id, address).expect(401)), 'not_signed_in');
  await h.signInWallet(client, wallet);
  assert.equal((await claim(client, clip.id, address).expect(200)).body.claim.status, 'confirmed');
  assert.equal(h.driver.landed[0].recipient, address);
});
