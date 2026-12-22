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
  const { body: challenge } = await h.challenge(clip.id, wallet).expect(200);
  for (const part of [clip.id, '0.081 SOL', wallet.publicKey.toBase58(), challenge.nonce, 'devnet']) assert.ok(challenge.message.includes(part));

  const { body } = await h.sendClaim(clip.id, wallet, challenge).expect(200);
  assert.equal(body.claim.status, 'confirmed');
  assert.equal(body.claim.explorerUrl, 'https://explorer.solana.com/tx/sig-1?cluster=devnet');
  assert.deepEqual(h.driver.landed, [{
    signature: 'sig-1', clipHashHex: clip.sha256, recipient: wallet.publicKey.toBase58(), scoreX10: 90, lamports: 81_000_000,
  }]);
  // Anyone with the id can read the clip, so the wallet is left out for them.
  assert.deepEqual((await h.getClip(clip.id)).claim, { ...body.claim, walletAddress: null });
  assert.deepEqual((await h.api().get('/api/stats')).body, { clipsScored: 1, payoutsConfirmed: 1, solPaid: 0.081, wallets: 1 });
});

test('a second claim is rejected, even with a challenge made earlier', async (t) => {
  const { h, wallet, clip } = await withClip(t);
  const { body: spare } = await h.challenge(clip.id, wallet).expect(200);
  await (await h.claim(clip.id, wallet)).status;
  assert.equal(code(await h.sendClaim(clip.id, wallet, spare).expect(409)), 'already_claimed');
  assert.equal(code(await h.challenge(clip.id, wallet).expect(409)), 'already_claimed');
  assert.equal(h.driver.landed.length, 1);
});

test('simultaneous claims produce exactly one payout', async (t) => {
  const { h, wallet, clip } = await withClip(t);
  const challenges = [];
  for (let i = 0; i < 6; i++) challenges.push((await h.challenge(clip.id, wallet).expect(200)).body);
  // Different challenges, plus the first one sent twice.
  const results = await Promise.all([...challenges, challenges[0]].map((c) => h.sendClaim(clip.id, wallet, c)));
  assert.equal(h.driver.landed.length, 1);
  assert.ok(results.some((res) => res.body.claim?.status === 'confirmed'));
  for (const res of results) {
    if (res.body.claim) assert.ok([null, 'sig-1', h.driver.landed[0].signature].includes(res.body.claim.signature));
    else assert.ok(['already_claimed', 'challenge_expired'].includes(code(res)));
  }
  assert.equal((await h.db.query('SELECT * FROM claims')).rows.length, 1);
});

test('wrong wallet and bad signatures are rejected', async (t) => {
  const { h, wallet, clip } = await withClip(t);
  const thief = newWallet();
  assert.equal(code(await h.challenge(clip.id, thief).expect(403)), 'wallet_mismatch');
  const { body: challenge } = await h.challenge(clip.id, wallet).expect(200);
  assert.equal(code(await h.sendClaim(clip.id, thief, challenge).expect(403)), 'wallet_mismatch');
  assert.equal(code(await h.sendClaim(clip.id, wallet, challenge, thief).expect(401)), 'bad_signature');
  assert.equal(code(await h.sendClaim(clip.id, wallet, { ...challenge, message: `${challenge.message} ` }).expect(401)), 'bad_signature');
  const garbage = { clipId: clip.id, walletAddress: wallet.publicKey.toBase58(), nonce: challenge.nonce, signature: '0OIl' };
  assert.equal(code(await h.api().post('/api/claims').send(garbage).expect(401)), 'bad_signature');
  assert.equal(h.driver.prepared.length, 0);
  // None of that used up the owner's challenge.
  await h.sendClaim(clip.id, wallet, challenge).expect(200);
});

test('expired, reused and borrowed challenges are rejected', async (t) => {
  const { h, wallet, clip } = await withClip(t);
  const { body: old } = await h.challenge(clip.id, wallet).expect(200);
  h.advance(5 * 60 * 1000 + 1);
  assert.equal(code(await h.sendClaim(clip.id, wallet, old).expect(410)), 'challenge_expired');

  const other = await h.submit(unique(), wallet);
  const { body: borrowed } = await h.challenge(other.id, wallet).expect(200);
  assert.equal(code(await h.sendClaim(clip.id, wallet, borrowed).expect(410)), 'challenge_expired');

  h.driver.prepareError = new Error('rpc down');
  const { body: once } = await h.challenge(clip.id, wallet).expect(200);
  assert.equal(code(await h.sendClaim(clip.id, wallet, once).expect(503)), 'payout_unavailable');
  h.driver.prepareError = null;
  assert.equal(code(await h.sendClaim(clip.id, wallet, once).expect(410)), 'challenge_expired');
  assert.equal(h.driver.landed.length, 0);
  // A failed attempt does not cost the owner the bounty.
  assert.equal((await h.claim(clip.id, wallet)).body.claim.status, 'confirmed');
});

test('a demo clip cannot claim', async (t) => {
  const h = await createHarness();
  t.after(() => h.close());
  const clip = await h.submit(unique(), null);
  assert.deepEqual([clip.status, clip.demo, clip.score, clip.payout.eligible, clip.payout.lamports], ['scored', true, 9, false, 0]);
  assert.equal(code(await h.challenge(clip.id, newWallet()).expect(422)), 'not_eligible');
});

test('crash between sign and submit does not double pay', async (t) => {
  const { h, wallet, clip } = await withClip(t);
  // The signature is already in the database when submit starts; then nothing is sent.
  let saved;
  h.driver.beforeSubmit = async () => { saved = (await claimRow(h, clip)).signature; throw new Error('process killed'); };
  assert.equal((await h.claim(clip.id, wallet)).body.claim.status, 'pending');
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
