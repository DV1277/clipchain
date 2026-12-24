import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness, newWallet, unique } from './helpers/app.ts';

const DAY = 24 * 60 * 60 * 1000;
const code = (res) => res.body.error?.code;
async function withClip(t, spec = {}, options = {}) {
  const h = await createHarness(options);
  t.after(() => h.close());
  const wallet = newWallet();
  const clip = await h.submit(unique(spec), wallet);
  return { h, wallet, clip };
}
const claimRow = async (h, clip) => (await h.db.query('SELECT * FROM claims WHERE clip_id = $1', [clip.id])).rows[0];

test('pays once, to the right wallet, and reports it', async (t) => {
  const { h, wallet, clip } = await withClip(t);
  const { body } = await h.claim(clip.id, wallet);
  assert.equal(body.claim.status, 'confirmed');
  assert.equal(body.claim.explorerUrl, 'https://explorer.solana.com/tx/sig-1?cluster=devnet');
  assert.deepEqual(h.driver.landed, [{
    signature: 'sig-1', clipHashHex: clip.sha256, recipient: wallet.publicKey.toBase58(), scoreX10: 90, lamports: 81_000_000,
  }]);
  // Anyone with the id can read the clip, so the wallet is left out for them.
  assert.deepEqual((await h.getClip(clip.id)).claim, { ...body.claim, walletAddress: null });
  assert.deepEqual((await h.api().get('/api/stats')).body, { clipsScored: 1, payoutsConfirmed: 1, solPaid: 0.081, wallets: 1 });
});

test('a second claim is rejected, even with a link made earlier', async (t) => {
  const { h, wallet, clip } = await withClip(t);
  const { body: spare } = await h.challenge(clip.id, wallet).expect(200);
  assert.equal((await h.claim(clip.id, wallet)).status, 200);
  assert.equal(code(await h.sendClaim(clip.id, wallet, spare).expect(409)), 'already_claimed');
  assert.equal(code(await h.challenge(clip.id, wallet).expect(409)), 'already_claimed');
  assert.equal(code(await h.claim(clip.id, wallet)), 'already_claimed');
  assert.equal(h.driver.landed.length, 1);
});

test('simultaneous claims, by account and by link, produce exactly one payout', async (t) => {
  const { h, wallet, clip } = await withClip(t);
  const { body: link } = await h.challenge(clip.id, wallet).expect(200);
  const results = await Promise.all([
    h.sendClaim(clip.id, wallet, link),
    ...Array.from({ length: 6 }, () => h.claim(clip.id, wallet)),
  ]);
  assert.equal(h.driver.landed.length, 1);
  assert.ok(results.some((res) => res.body.claim?.status === 'confirmed'));
  for (const res of results) {
    if (res.body.claim) assert.ok([null, h.driver.landed[0].signature].includes(res.body.claim.signature));
    else assert.equal(code(res), 'already_claimed');
  }
  assert.equal((await h.db.query('SELECT * FROM claims')).rows.length, 1);
});

test('another wallet and bad signatures are rejected', async (t) => {
  const { h, wallet, clip } = await withClip(t);
  const thief = newWallet();
  // To anyone else the clip does not exist.
  assert.equal(code(await h.claim(clip.id, thief)), 'not_found');
  assert.equal(code(await h.challenge(clip.id, thief).expect(404)), 'not_found');
  // Nor does its owner's session reach a wallet that never signed.
  const mine = await h.claimant(clip.id, wallet);
  const res = await h.api().post(`/api/clips/${clip.id}/claim`).set(mine).send({ walletAddress: thief.publicKey.toBase58() }).expect(403);
  assert.equal(code(res), 'wallet_not_verified');

  const { body: link } = await h.challenge(clip.id, wallet).expect(200);
  assert.equal(code(await h.sendClaim(clip.id, wallet, link, thief).expect(401)), 'bad_signature');
  assert.equal(code(await h.sendClaim(clip.id, wallet, { ...link, message: `${link.message} ` }).expect(400)), 'invalid_message');
  const garbage = { walletAddress: wallet.publicKey.toBase58(), message: link.message, signature: '0OIl' };
  assert.equal(code(await h.api().post(`/api/handoffs/${link.nonce}/claim`).send(garbage).expect(401)), 'bad_signature');
  assert.equal(h.driver.prepared.length, 0);
  // None of that used up the owner's link.
  await h.sendClaim(clip.id, wallet, link).expect(200);
});

test('expired, used and borrowed links are rejected, and a failed payment can be asked for again', async (t) => {
  const { h, wallet, clip } = await withClip(t);
  const { body: old } = await h.challenge(clip.id, wallet).expect(200);
  h.advance(10 * 60 * 1000 + 1);
  assert.equal(code(await h.sendClaim(clip.id, wallet, old).expect(410)), 'handoff_expired');

  const other = await h.submit(unique(), wallet);
  const { body: borrowed } = await h.challenge(other.id, wallet).expect(200);
  const { body: once } = await h.challenge(clip.id, wallet).expect(200);
  assert.equal(code(await h.sendClaim(clip.id, wallet, { ...borrowed, nonce: once.nonce }).expect(400)), 'invalid_message');

  h.driver.prepareError = new Error('rpc down');
  assert.equal(code(await h.sendClaim(clip.id, wallet, once).expect(503)), 'payout_unavailable');
  h.driver.prepareError = null;
  assert.equal(code(await h.sendClaim(clip.id, wallet, once).expect(410)), 'handoff_used');
  assert.equal(h.driver.landed.length, 0);
  // A failed attempt does not cost the owner the bounty.
  assert.equal((await h.claim(clip.id, wallet)).body.claim.status, 'confirmed');
});

test('a demo clip left from the old website cannot claim', async (t) => {
  const h = await createHarness();
  t.after(() => h.close());
  const clip = await h.submit(unique(), null);
  assert.deepEqual([clip.status, clip.demo, clip.score, clip.payout.eligible, clip.payout.lamports], ['scored', true, 9, false, 0]);
  const wallet = newWallet();
  const { userId } = await h.account(wallet);
  await h.db.query('UPDATE clips SET user_id = $2 WHERE id = $1', [clip.id, userId]);
  assert.equal(code(await h.claim(clip.id, wallet)), 'not_eligible');
});

test('crash between sign and submit does not double pay', async (t) => {
  const { h, wallet, clip } = await withClip(t);
  // The signature is already in the database when submit starts; then nothing is sent.
  // Sending is not awaited, so the hook may finish after the reply (it does on
  // a slow database): wait for it before looking.
  let saved;
  let hookDone;
  const hookRan = new Promise((resolve) => { hookDone = resolve; });
  h.driver.beforeSubmit = async () => {
    try { saved = (await claimRow(h, clip)).signature; } finally { hookDone(); }
    throw new Error('process killed');
  };
  assert.equal((await h.claim(clip.id, wallet)).body.claim.status, 'pending');
  await hookRan;
  assert.equal(saved, 'sig-1');
  h.driver.beforeSubmit = null;
  h.restart();

  // While the old transfer could still land, nothing new is signed.
  assert.equal((await h.claim(clip.id, wallet)).body.claim.status, 'pending');
  await h.services().claims.settlePending();
  assert.equal(h.driver.prepared.length, 1);

  // Once its blockhash has expired a new one may be signed.
  h.driver.states.set('sig-1', 'expired');
  const retry = (await h.claim(clip.id, wallet)).body.claim;
  assert.deepEqual([retry.status, retry.signature], ['confirmed', 'sig-2']);
  assert.equal(h.driver.landed.length, 1);
});

test('crash after submit: the first transfer is found and not repeated', async (t) => {
  for (const finder of ['retry', 'timer']) {
    const { h, wallet, clip } = await withClip(t);
    h.driver.onSubmit = 'pending';
    assert.equal((await h.claim(clip.id, wallet)).body.claim.status, 'pending');
    h.restart();
    h.driver.states.set('sig-1', 'confirmed');
    if (finder === 'retry') assert.equal((await h.claim(clip.id, wallet)).body.claim.signature, 'sig-1');
    else await h.services().claims.settlePending();
    assert.equal((await claimRow(h, clip)).status, 'confirmed');
    assert.equal(h.driver.prepared.length, 1);
  }
});

test('an unreachable network never leads to a second transfer', async (t) => {
  const { h, wallet, clip } = await withClip(t);
  const { status } = h.driver;
  h.driver.status = async () => { throw new Error('rpc down'); };
  assert.equal((await h.claim(clip.id, wallet)).body.claim.status, 'pending');
  assert.equal((await h.claim(clip.id, wallet)).body.claim.status, 'pending');
  assert.equal(h.driver.prepared.length, 1);
  h.driver.status = status;
  await h.services().claims.settlePending();
  assert.equal((await claimRow(h, clip)).status, 'confirmed');
});

test('a claim abandoned before signing is released', async (t) => {
  const { h, wallet, clip } = await withClip(t);
  const { prepare } = h.driver;
  let arrived;
  const reached = new Promise((resolve) => { arrived = resolve; });
  let fail;
  h.driver.prepare = () => { arrived(); return new Promise((_, reject) => { fail = reject; }); };
  const stuck = h.claim(clip.id, wallet);
  await reached;
  h.advance(3 * 60 * 1000);
  await h.services().claims.settlePending();
  assert.equal((await claimRow(h, clip)).status, 'failed');
  h.driver.prepare = prepare;
  assert.equal((await h.claim(clip.id, wallet)).body.claim.status, 'confirmed');
  fail(new Error('late'));
  await stuck;
  assert.equal((await claimRow(h, clip)).status, 'confirmed');
});

test('the daily cap holds under parallel claims and resets after a day', async (t) => {
  const { h, wallet, clip } = await withClip(t, {}, { tweak: (config) => { config.bounty.dailyCapLamports = 170_000_000; } });
  const clips = [clip, await h.submit(unique(), wallet), await h.submit(unique(), wallet)];
  const results = await Promise.all(clips.map((c) => h.claim(c.id, wallet)));
  assert.deepEqual(results.map((res) => res.status).sort(), [200, 200, 429]);
  assert.equal(h.driver.landed.length, 2);
  const blocked = results.findIndex((res) => res.status === 429);
  assert.equal(code(results[blocked]), 'daily_cap_reached');
  h.advance(DAY + 1000);
  assert.equal((await h.claim(clips[blocked].id, wallet)).body.claim.status, 'confirmed');
});

test('the database itself refuses a second claim for the same file', async (t) => {
  const { h, clip, wallet } = await withClip(t);
  const other = await h.submit(unique(), wallet);
  const insert = (clipId) => h.db.query(
    `INSERT INTO claims (id, clip_id, clip_hash, wallet_address, lamports, payout_mode) VALUES (gen_random_uuid(), $1, $2, 'w', 1, 'treasury')`,
    [clipId, clip.sha256],
  );
  await insert(clip.id);
  await assert.rejects(insert(other.id), /unique/);
});
