import { Readable } from 'stream';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { createHarness, newWallet, unique } from './helpers/app.ts';

const DAY = 24 * 60 * 60 * 1000;
const code = (res) => res.body.error?.code;
async function withApp(t, options) {
  const h = await createHarness(options);
  t.after(() => h.close());
  return h;
}

test('scores a clip, works out the bounty and leaves no temp file', async (t) => {
  const h = await withApp(t);
  const clip = await h.submit(unique({ scoreX10: 90 }), newWallet());
  assert.equal(clip.status, 'scored');
  assert.equal(clip.score, 9);
  assert.deepEqual([clip.payout.eligible, clip.payout.lamports, clip.payout.sol], [true, 81_000_000, 0.081]);
  assert.deepEqual(clip.stages, { storage: 'done', fingerprint: 'done', twelvelabs: 'skipped', gemini: 'done', scoring: 'skipped' });
  assert.equal(clip.sha256.length, 64);
  assert.equal(clip.claim, null);
  assert.deepEqual(fs.readdirSync(h.config.tmpDir), []);
});

test('failed AI pays nothing', async (t) => {
  const h = await withApp(t);
  const wallet = newWallet();
  for (const [spec, status] of [[{ outcome: 'needs_review' }, 'needs_review'], [{ outcome: 'unscorable' }, 'unscorable'], [{ crash: true }, 'error']]) {
    const clip = await h.submit(unique(spec), wallet);
    assert.equal(clip.status, status);
    assert.equal(clip.score, null);
    assert.ok(clip.message);
    assert.deepEqual([clip.payout.eligible, clip.payout.lamports], [false, 0]);
    assert.equal(code(await h.challenge(clip.id, wallet).expect(422)), 'not_eligible');
  }
  assert.equal(h.driver.prepared.length, 0);
});

test('a score below the minimum pays nothing', async (t) => {
  const h = await withApp(t);
  const clip = await h.submit(unique({ scoreX10: 59 }), newWallet());
  assert.deepEqual([clip.status, clip.payout.eligible, clip.payout.lamports], ['scored', false, 0]);
});

test('exact duplicate is rejected without using the AI', async (t) => {
  const h = await withApp(t);
  const spec = unique();
  await h.submit(spec, newWallet());
  const copy = await h.submit(spec, newWallet());
  assert.equal(copy.status, 'duplicate');
  assert.deepEqual(copy.duplicate, { kind: 'exact', similarity: 1 });
  assert.equal(copy.payout.eligible, false);
  assert.equal(h.analyzer.calls, 1);
});

test('near duplicate is rejected, a different clip is not', async (t) => {
  const h = await withApp(t);
  const frames = Array.from({ length: 10 }, (_, i) => `frame${i}`);
  await h.submit(unique({ frames }), newWallet());
  const copy = await h.submit(unique({ frames: [...frames.slice(0, 9), 'other'] }), newWallet());
  assert.equal(copy.status, 'duplicate');
  assert.deepEqual(copy.duplicate, { kind: 'near', similarity: 0.9 });
  const different = await h.submit(unique({ frames: [...frames.slice(0, 5), 'a', 'b', 'c', 'd', 'e'] }), newWallet());
  assert.equal(different.status, 'scored');
});

test('the fingerprint is taken while the models work', async (t) => {
  const h = await withApp(t);
  let modelsStarted;
  const started = new Promise((resolve) => { modelsStarted = resolve; });
  const { analyzeClip, frameHashes } = h.analyzer;
  h.analyzer.analyzeClip = (args) => { modelsStarted(); return analyzeClip(args); };
  // Waiting for the models here would hang if the two ran one after the other.
  h.analyzer.frameHashes = async (filePath) => { await started; return frameHashes(filePath); };
  const clip = await h.submit(unique({ scoreX10: 80 }), newWallet());
  assert.deepEqual([clip.status, clip.stages.fingerprint], ['scored', 'done']);
});

test('two copies analysed at the same time: only one becomes payable', async (t) => {
  const h = await withApp(t);
  // Different files with the same pictures, so both reach the models.
  const copy = () => unique({ frames: ['same'] });
  let open;
  h.analyzer.gate = new Promise((resolve) => { open = resolve; });
  const ids = [await h.upload(copy()), await h.upload(copy())];
  for (const id of ids) await h.process(id, newWallet()).expect(202);
  while (h.analyzer.calls < 2) await new Promise((resolve) => { setTimeout(resolve, 5); });
  open();
  await h.services().pipeline.idle();
  const statuses = (await Promise.all(ids.map(h.getClip))).map((clip) => clip.status).sort();
  assert.deepEqual(statuses, ['duplicate', 'scored']);
});

test('demo, failed and one-model clips do not block the real owner', async (t) => {
  const h = await withApp(t);
  for (const first of ['demo', 'needs_review', 'crash']) {
    const spec = unique();
    const analyze = h.analyzer.analyzeClip;
    if (first === 'needs_review') h.analyzer.analyzeClip = async () => ({ outcome: 'needs_review', scoreX10: null, receipt: { agreement: 'single' }, message: 'Unsure.' });
    if (first === 'crash') h.analyzer.analyzeClip = async () => { throw new Error('boom'); };
    await h.submit(spec, first === 'demo' ? null : newWallet());
    h.analyzer.analyzeClip = analyze;
    const owner = await h.submit(spec, newWallet());
    assert.equal(owner.status, 'scored', `blocked by a ${first} clip`);
    assert.equal(owner.payout.eligible, true);
  }
});

test('a clip waiting for review blocks the same and similar files', async (t) => {
  const h = await withApp(t);
  const spec = unique({ outcome: 'needs_review', agreement: 'conflict', frames: ['a', 'b'] });
  const first = await h.submit(spec, newWallet());
  assert.equal(first.status, 'needs_review');
  assert.equal((await h.submit(spec, newWallet())).duplicate.kind, 'exact');
  assert.equal((await h.submit(unique({ frames: ['a', 'b'] }), newWallet())).duplicate.kind, 'near');
  // An exact copy is stopped before the AI. A near copy is found while the
  // models work, so it costs one AI call but is still never paid.
  assert.equal(h.analyzer.calls, 2);
});

test('the check made while saving applies the same review rule', async (t) => {
  const h = await withApp(t);
  // Both copies pass the first check, then finish one after the other.
  const race = async (agreement, secondOutcome) => {
    const copy = () => unique({ frames: [`race-${agreement}-${secondOutcome}`] });
    const { analyzeClip } = h.analyzer;
    const finish = [];
    h.analyzer.analyzeClip = () => new Promise((resolve) => { finish.push(resolve); });
    const ids = [await h.upload(copy()), await h.upload(copy())];
    for (const [i, id] of ids.entries()) {
      await h.process(id, newWallet()).expect(202);
      while (finish.length <= i) await new Promise((resolve) => { setTimeout(resolve, 5); });
    }
    const result = (outcome, kind) => ({ outcome, scoreX10: outcome === 'scored' ? 90 : null, receipt: { agreement: kind }, message: null });
    finish[0](result('needs_review', agreement));
    while ((await h.getClip(ids[0])).status === 'processing') await new Promise((resolve) => { setTimeout(resolve, 5); });
    finish[1](result(secondOutcome, 'exact'));
    await h.services().pipeline.idle();
    h.analyzer.analyzeClip = analyzeClip;
    return (await h.getClip(ids[1])).status;
  };
  assert.equal(await race('conflict', 'scored'), 'duplicate');
  assert.equal(await race('conflict', 'needs_review'), 'duplicate');
  assert.equal(await race('single', 'scored'), 'scored');
});

test('a low score cannot be re-rolled by sending the file again', async (t) => {
  const h = await withApp(t);
  const spec = unique({ scoreX10: 30 });
  const wallet = newWallet();
  await h.submit(spec, wallet);
  assert.equal((await h.submit(spec, wallet)).status, 'duplicate');
});

test('hostile text is stored and returned as plain data', async (t) => {
  const h = await withApp(t);
  const title = `"; rm -rf / #$(whoami)../../etc/passwd'); DROP TABLE clips;--<script>`;
  const clip = await h.submit(unique(), newWallet(), { title, location: 'a\u0000b\n\u001b[31m', filename: '../../evil.mp4' });
  assert.equal(clip.status, 'scored');
  assert.equal(clip.title, title);
  assert.equal(clip.location, 'a b [31m');
  const { rows } = await h.db.query('SELECT storage_key FROM clips WHERE id = $1', [clip.id]);
  assert.match(rows[0].storage_key, /^clips\/[0-9a-f-]{36}\.mp4$/);
});

test('a URL in place of an id is rejected', async (t) => {
  const h = await withApp(t);
  const url = 'http://169.254.169.254/latest/meta-data';
  const wallet = newWallet();
  const inPath = encodeURIComponent(url);
  assert.equal(code(await h.api().get(`/api/clips/${inPath}`).expect(400)), 'invalid_id');
  assert.equal(code(await h.process(inPath, wallet).expect(400)), 'invalid_id');
  assert.equal(code(await h.challenge(url, wallet).expect(400)), 'invalid_id');
  assert.equal(code(await h.api().post('/api/feedback').send({ clipId: url, scoreFeltRight: 'yes', reasonClear: 'yes' }).expect(400)), 'invalid_id');
});

test('oversized clips are rejected, declared or not', async (t) => {
  const h = await withApp(t);
  assert.equal(code(await h.api().post('/api/uploads').send({ contentType: 'video/mp4', size: 1001 }).expect(413)), 'clip_too_large');

  const id = await h.upload(unique());
  const { rows } = await h.db.query('SELECT storage_key FROM clips WHERE id = $1', [id]);
  await h.storage.write(rows[0].storage_key, Readable.from([Buffer.alloc(1001)]), 5000);
  assert.equal(code(await h.process(id, newWallet()).expect(413)), 'clip_too_large');
  assert.equal(await h.storage.head(rows[0].storage_key), null);
  assert.equal(h.analyzer.calls, 0);
});

test('overlong clips and files that are not videos are rejected before the AI', async (t) => {
  const h = await withApp(t);
  const long = await h.submit(unique({ seconds: 61 }), newWallet());
  assert.deepEqual([long.status, long.payout.eligible], ['unscorable', false]);
  assert.match(long.message, /60 seconds/);
  const junk = await h.submit(Buffer.from('not a video'), newWallet());
  assert.equal(junk.status, 'unscorable');
  assert.equal(h.analyzer.calls, 0);
});

test('processing needs a finished upload and happens once', async (t) => {
  const h = await withApp(t);
  const { body } = await h.api().post('/api/uploads').send({ contentType: 'video/webm', size: 10 }).expect(201);
  assert.equal(code(await h.process(body.clipId, null).expect(409)), 'upload_missing');
  const id = await h.upload(unique());
  const results = await Promise.all([h.process(id, null), h.process(id, null)]);
  assert.deepEqual(results.map((res) => res.status).sort(), [202, 409]);
  await h.services().pipeline.idle();
  assert.equal(h.analyzer.calls, 1);
});

test('every field is validated', async (t) => {
  const h = await withApp(t);
  const id = await h.upload(unique());
  const bad = [{ title: '' }, { title: 'x'.repeat(121) }, { title: { $ne: 1 } }, { category: 'Magic' }, { location: 5 },
    { rightsConfirmed: 'true' }, { rightsConfirmed: false }, { walletAddress: 'nope' }, { walletAddress: undefined }];
  for (const extra of bad) await h.process(id, null, extra).expect(400);
  for (const upload of [{ contentType: 'text/html', size: 5 }, { contentType: 'video/mp4', size: '5' }, { contentType: 'video/mp4', size: -1 }, []]) {
    await h.api().post('/api/uploads').send(upload).expect(400);
  }
  const broken = await h.api().post('/api/uploads').set('Content-Type', 'application/json').send('{"a":').expect(400);
  assert.equal(code(broken), 'invalid_request');
});

test('daily limits hold under parallel requests', async (t) => {
  const h = await withApp(t, { tweak: (config) => { config.limits.clipsPerWalletPerDay = 2; config.limits.clipsPerIpPerDay = 3; } });
  const wallet = newWallet();
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(await h.upload(unique()));
  const results = await Promise.all(ids.map((id) => h.process(id, wallet)));
  assert.deepEqual(results.map((res) => res.status).sort(), [202, 202, 429, 429]);
  await h.process(await h.upload(unique()), newWallet()).expect(202);
  assert.equal(code(await h.process(await h.upload(unique()), newWallet()).expect(429)), 'daily_limit_reached');
  h.advance(DAY + 1000);
  await h.process(await h.upload(unique()), wallet).expect(202);
});

test('clips left in processing are resumed, but not forever', async (t) => {
  const h = await withApp(t);
  const insert = async (attempts) => {
    const id = await h.upload(unique());
    await h.db.query(`UPDATE clips SET status = 'processing', title = 'x', category = 'Other', demo = true, attempts = $2 WHERE id = $1`, [id, attempts]);
    return id;
  };
  const [fresh, crashing] = [await insert(1), await insert(3)];
  h.restart();
  assert.equal(await h.services().pipeline.resume(), 2);
  await h.services().pipeline.idle();
  assert.equal((await h.getClip(fresh)).status, 'scored');
  assert.equal((await h.getClip(crashing)).status, 'error');
});

test('retention deletes videos but keeps scores', async (t) => {
  const h = await withApp(t);
  const wallet = newWallet();
  const clip = await h.submit(unique(), wallet);
  const abandoned = await h.upload(unique());
  const key = async (id) => (await h.db.query('SELECT storage_key FROM clips WHERE id = $1', [id])).rows[0].storage_key;
  h.advance(2 * DAY);
  assert.equal(await h.services().runRetention(), 1);
  assert.equal(await h.storage.head(await key(abandoned)), null);
  assert.ok(await h.storage.head(await key(clip.id)));
  h.advance(29 * DAY);
  assert.equal(await h.services().runRetention(), 1);
  assert.equal(await h.storage.head(await key(clip.id)), null);
  const after = await h.getClip(clip.id);
  assert.deepEqual([after.status, after.score], ['scored', 9]);
  assert.ok(after.receipt);
  assert.equal(await h.services().runRetention(), 0);
});

test('health, config, stats, feedback, 404, CORS and headers', async (t) => {
  const h = await withApp(t);
  const health = await h.api().get('/api/health').set('Origin', 'http://evil.example').expect(200);
  assert.deepEqual(health.body, { status: 'ok', cluster: 'devnet', payoutMode: 'treasury', database: 'ok' });
  assert.equal(health.headers['access-control-allow-origin'], 'http://localhost:3000');
  assert.equal(health.headers['x-powered-by'], undefined);
  const { body: config } = await h.api().get('/api/config').expect(200);
  assert.deepEqual([config.minScore, config.coefficientSol, config.maxPayoutSol, config.payoutAddress], [6, 0.001, 0.1, 'TreasuryAddress']);
  assert.deepEqual((await h.api().get('/api/stats')).body, { clipsScored: 0, payoutsConfirmed: 0, solPaid: 0, wallets: 0 });
  assert.equal(code(await h.api().get('/api/nope').expect(404)), 'not_found');

  const clip = await h.submit(unique(), null);
  const feedback = { clipId: clip.id, scoreFeltRight: 'yes', reasonClear: 'partly', comment: 'ok' };
  assert.deepEqual((await h.api().post('/api/feedback').send(feedback).expect(201)).body, { ok: true });
  await h.api().post('/api/feedback').send({ ...feedback, reasonClear: 'maybe' }).expect(400);
  // The new result screen sends one answer and no reason question.
  await h.api().post('/api/feedback').send({ clipId: clip.id, scoreFeltRight: 'too_high' }).expect(201);
  await h.api().post('/api/feedback').send({ clipId: clip.id, scoreFeltRight: 'way_off' }).expect(400);
  await h.api().post('/api/feedback').send({ ...feedback, clipId: '00000000-0000-4000-8000-000000000000' }).expect(404);
});

test('rate limits count the real client and ignore a forged address', async (t) => {
  const h = await withApp(t, { rateLimits: true });
  const send = (forwarded) => h.api().post('/api/feedback').set('X-Forwarded-For', forwarded).send({});
  // A made-up first entry, the real client, then Cloudflare.
  for (let i = 0; i < 20; i++) await send(`1.2.3.${i}, 203.0.113.9, 172.64.0.1`).expect(400);
  assert.equal(code(await send('9.9.9.9, 203.0.113.9, 172.64.0.1').expect(429)), 'rate_limited');
  await send('203.0.113.10, 172.64.0.1').expect(400);
});

test('a held demo clip is not promised a review by a person', async (t) => {
  const h = await withApp(t);
  const held = { outcome: 'needs_review', agreement: 'conflict' };
  const demo = await h.submit(unique(held), null);
  assert.equal(demo.status, 'needs_review');
  assert.match(demo.message, /Demo clips are not reviewed/);
  // With a wallet, the message from scoring is passed on unchanged.
  assert.equal((await h.submit(unique(held), newWallet())).message, 'The models could not score this clip.');
});
