// The new scoring flow over HTTP: uploads in pieces, /score, and what each
// person gets to see.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { sourceKey } from '../src/clips/source.ts';
import { createHarness, newWallet, readSpec, unique, stubLogger } from './helpers/app.ts';
import { createApp } from '../src/app.ts';
import { fuse } from '../src/scoring/fuse.ts';
import { createPipeline, keptPart, modelTitle } from '../src/clips/pipeline.ts';
import { createReview } from '../src/clips/review.ts';
import request from 'supertest';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const code = (res) => res.body.error?.code;
const smallParts = (config) => { config.uploads.partBytes = 100; };

async function withApp(t, options = {}) {
  const h = await createHarness({ testUserHeader: true, ...options });
  t.after(() => h.close());
  return h;
}
// A "video" of exactly `size` bytes.
function sized(size, spec = {}) {
  const base = { ...unique(spec), pad: '' };
  base.pad = 'x'.repeat(size - JSON.stringify(base).length);
  return Buffer.from(JSON.stringify(base));
}
const chunk = (bytes, session, n) => bytes.subarray((n - 1) * session.partSize, n * session.partSize);
const row = async (h, id) => (await h.db.query('SELECT * FROM clips WHERE id = $1', [id])).rows[0];
const partsDir = (h) => path.join(h.config.localObjectsDir, 'multipart');
const openUploads = (h) => (fs.existsSync(partsDir(h)) ? fs.readdirSync(partsDir(h)) : []);
const waitFor = async (condition) => { while (!await condition()) await new Promise((resolve) => { setTimeout(resolve, 5); }); };

const answer = (provider, extra = {}) => ({
  provider, model: 'm', eventType: `${provider} event`, category: 'Wildlife', frequencyClass: 'rare', confidence: 0.8,
  authenticity: 'original', description: 'd', evidence: ['a', 'b'], ...extra,
});
const judged = (answers) => async () => fuse(answers, null);

test('a file goes up in pieces, is joined, and is scored', async (t) => {
  const h = await withApp(t, { tweak: smallParts });
  const bytes = sized(250, { scoreX10: 80 });
  const { body } = await h.start(bytes.length, 'ana').expect(201);
  assert.deepEqual([body.partSize, body.partCount, body.parts.length], [100, 3, 3]);
  assert.ok(Math.abs(Date.parse(body.parts[0].expiresAt) - h.clock().getTime() - HOUR) < 60_000);
  assert.deepEqual(body.parts.map((p) => p.partNumber), [1, 2, 3]);

  // Sent out of order, as three at a time would.
  for (const n of [3, 1, 2]) await h.putPart(body.parts[n - 1], chunk(bytes, body, n)).expect(200);
  assert.deepEqual((await h.complete(body.clipId, 'ana').expect(200)).body, { clipId: body.clipId, size: 250 });
  const stored = await row(h, body.clipId);
  assert.deepEqual(fs.readFileSync(path.join(h.config.localObjectsDir, stored.storage_key)), bytes);
  assert.deepEqual([stored.upload_id, openUploads(h)], [null, []]);

  const { body: queued } = await h.score(body.clipId, 'ana').expect(202);
  assert.deepEqual([queued.status, queued.chewStage, queued.isOwner, queued.title, queued.titleSource, queued.trim],
    ['processing', 'reading_frames', true, null, null, null]);
  await h.services().pipeline.idle();
  const clip = await h.view(body.clipId, 'ana');
  assert.deepEqual([clip.status, clip.score, clip.chewStage, clip.demo, clip.trim, clip.durationSeconds],
    ['scored', 8, null, false, null, 10]);
  assert.equal(h.video.cuts.length, 0);
  const after = await row(h, body.clipId);
  assert.deepEqual([after.user_id, after.wallet_address], ['ana', null]);
  assert.ok(after.consented_at);
  assert.deepEqual(fs.readdirSync(h.config.tmpDir), []);
});

test('a file no bigger than one part is one part', async (t) => {
  const h = await withApp(t);
  const { body } = await h.start(500).expect(201);
  assert.deepEqual([body.partSize, body.partCount, body.parts.length], [500, 1, 1]);
  assert.equal(body.upload, undefined);
});

test('a reopened page sees what arrived and sends only the rest', async (t) => {
  const h = await withApp(t, { tweak: smallParts });
  const bytes = sized(250);
  const { body } = await h.start(bytes.length).expect(201);
  await h.putPart(body.parts[0], chunk(bytes, body, 1)).expect(200);
  await h.putPart(body.parts[2], chunk(bytes, body, 3)).expect(200);

  const progress = (await h.api().get(`/api/uploads/${body.clipId}`).expect(200)).body;
  assert.deepEqual(progress, { clipId: body.clipId, size: 250, partSize: 100, partCount: 3, uploadedParts: [1, 3], complete: false });

  h.advance(2 * HOUR); // the first links are dead by now
  assert.equal(code(await h.putPart(body.parts[1], chunk(bytes, body, 2)).expect(403)), 'link_expired');
  const fresh = (await h.api().post(`/api/uploads/${body.clipId}/parts`).send({ partNumbers: [2, 2] }).expect(200)).body;
  assert.deepEqual(fresh.parts.map((p) => p.partNumber), [2]);
  await h.putPart(fresh.parts[0], chunk(bytes, body, 2)).expect(200);
  await h.complete(body.clipId).expect(200);

  const done = (await h.api().get(`/api/uploads/${body.clipId}`).expect(200)).body;
  assert.deepEqual([done.complete, done.uploadedParts], [true, [1, 2, 3]]);
  await h.complete(body.clipId).expect(200); // asking twice does no harm
  assert.equal(code(await h.api().post(`/api/uploads/${body.clipId}/parts`).send({ partNumbers: [1] }).expect(409)), 'upload_complete');
});

test('an upload with a part missing is not completed', async (t) => {
  const h = await withApp(t, { tweak: smallParts });
  const bytes = sized(250);
  const { body } = await h.start(bytes.length).expect(201);
  await h.putPart(body.parts[0], chunk(bytes, body, 1)).expect(200);
  assert.equal(code(await h.complete(body.clipId).expect(409)), 'upload_incomplete');
  assert.equal(code(await h.score(body.clipId).expect(409)), 'upload_missing');
  assert.equal(await h.storage.head((await row(h, body.clipId)).storage_key), null);
});

test('parts of the wrong size are refused, and so is a total that does not add up', async (t) => {
  const h = await withApp(t, { tweak: smallParts });
  const bytes = sized(250);
  const { body } = await h.start(bytes.length).expect(201);
  // Too short, too long, and the last part sent as a full one.
  await h.putPart(body.parts[0], bytes.subarray(0, 99)).expect(400);
  await h.putPart(body.parts[0], bytes.subarray(0, 101)).expect(400);
  await h.putPart(body.parts[2], bytes.subarray(0, 100)).expect(400);
  for (const n of [1, 2, 3]) await h.putPart(body.parts[n - 1], chunk(bytes, body, n)).expect(200);
  // As if storage held something else than was signed for.
  const { upload_id: uploadId } = await row(h, body.clipId);
  fs.writeFileSync(path.join(partsDir(h), uploadId, '2'), 'short');
  assert.equal(code(await h.complete(body.clipId).expect(409)), 'size_mismatch');
  const progress = (await h.api().get(`/api/uploads/${body.clipId}`).expect(200)).body;
  assert.deepEqual(progress.uploadedParts, [1, 3]);
});

test('part links cannot be altered, and part numbers cannot reach elsewhere', async (t) => {
  const h = await withApp(t, { tweak: smallParts });
  const bytes = sized(250);
  const { body } = await h.start(bytes.length).expect(201);
  const other = (await h.start(bytes.length).expect(201)).body;
  const [one, two] = body.parts.map((p) => h.local(p.url));
  const put = (url) => h.api().put(url).send(bytes.subarray(0, 100));

  await put(one.replace('/parts/1?', '/parts/2?')).expect(403); // a link is for one part
  await put(one.replace(body.clipId, other.clipId)).expect(403); // and one upload
  await put(one.replace(/signature=[0-9a-f]+/, `signature=${'0'.repeat(64)}`)).expect(403);
  await put(one.replace(/expires=\d+/, `expires=${h.clock().getTime() + 30 * DAY}`)).expect(403);
  await put(`${one}&signature=abc`).expect(403);
  await put(two.split('?')[0]).expect(403);
  for (const bad of ['0', '4', '1.5', '-1', '%2E%2E%2F%2E%2E%2Fetc', '99999999']) {
    await put(one.replace('/parts/1?', `/parts/${bad}?`)).expect(404);
  }
  await put('/api/uploads/local/..%2F..%2Fetc/parts/1').expect(400);
  assert.deepEqual(openUploads(h).map((id) => fs.readdirSync(path.join(partsDir(h), id))), [[], []]);

  for (const partNumbers of [undefined, [], [0], [4], [1.5], ['1'], [null], 'all', [1, 1, 1, 1], { length: 1 }]) {
    await h.api().post(`/api/uploads/${body.clipId}/parts`).send({ partNumbers }).expect(400);
  }
  for (const size of [0, -1, 1.5, '100', 1001, 1e300, null]) {
    const res = await h.api().post('/api/uploads').send({ contentType: 'video/mp4', size });
    assert.ok(res.status === 400 || res.status === 413, `size ${size}`);
  }
  await h.api().post('/api/uploads').send({ contentType: 'image/png', size: 10 }).expect(400);
  await h.api().post('/api/uploads').send({ contentType: 'toString', size: 10 }).expect(400);
});

test('nobody else can see, finish or score an upload that has an owner', async (t) => {
  const h = await withApp(t, { tweak: smallParts });
  const bytes = sized(150);
  const { body } = await h.start(bytes.length, 'ana').expect(201);
  for (const user of ['ben', null]) {
    const as = user ? { 'X-Test-User': user } : {};
    await h.api().get(`/api/uploads/${body.clipId}`).set(as).expect(404);
    await h.api().post(`/api/uploads/${body.clipId}/parts`).set(as).send({ partNumbers: [1] }).expect(404);
    await h.complete(body.clipId, user).expect(404);
  }
  for (const n of [1, 2]) await h.putPart(body.parts[n - 1], chunk(bytes, body, n)).expect(200);
  await h.complete(body.clipId, 'ana').expect(200);
  assert.equal(code(await h.score(body.clipId, 'ben').expect(404)), 'not_found');
  assert.equal(code(await h.score(body.clipId).expect(404)), 'not_found');
  await h.score(body.clipId, 'ana').expect(202);
});

test('scoring needs consent and sensible trim points', async (t) => {
  const h = await withApp(t);
  const id = await h.uploadInParts(unique());
  for (const extra of [{ confirmed: false }, { confirmed: 'true' }, { confirmed: undefined }]) {
    assert.equal(code(await h.score(id, null, extra).expect(400)), 'invalid_request');
  }
  for (const extra of [{ trimStart: -1 }, { trimStart: '1' }, { trimEnd: null, trimStart: 1e9 }, { trimStart: 5, trimEnd: 5 },
    { trimStart: 6, trimEnd: 5 }, { trimEnd: 0 }, { trimStart: [1] }, { trimEnd: { valueOf: 1 } }]) {
    assert.equal(code(await h.score(id, null, extra).expect(400)), 'invalid_request', JSON.stringify(extra));
  }
  assert.equal(code(await h.score(id, null, { trimStart: 0, trimEnd: 61 }).expect(400)), 'clip_too_long');
  assert.equal(code(await h.score(id, null, { trimEnd: 60.5 }).expect(400)), 'clip_too_long');
  assert.equal((await row(h, id)).status, 'awaiting_upload');

  await h.score(id, null, { trimStart: 10.1, trimEnd: 70.1 }).expect(202); // exactly 60 s
  assert.equal(code(await h.score(id).expect(409)), 'already_submitted');
  assert.equal(code(await h.complete(id).expect(409)), 'already_submitted');
});

test('only the kept part is measured, fingerprinted and scored', async (t) => {
  const h = await withApp(t);
  const clip = await h.feed(unique({ seconds: 100 }), 'ana', { trimStart: 10, trimEnd: 40 });
  assert.deepEqual([clip.status, clip.trim, clip.durationSeconds], ['scored', { start: 10, end: 40 }, 30]);
  assert.deepEqual(h.video.cuts, [{ start: 10, end: 40 }]);
  assert.deepEqual(fs.readdirSync(h.config.tmpDir), []);

  // An end past the file is the end of the file.
  const tail = await h.feed(unique({ seconds: 70 }), 'ana', { trimStart: 20, trimEnd: 75 });
  assert.deepEqual([tail.status, tail.trim], ['scored', { start: 20, end: 70 }]);
});

test('trim points that keep the whole file change nothing', async (t) => {
  const h = await withApp(t);
  const clip = await h.feed(unique({ seconds: 30 }), 'ana', { trimStart: 0, trimEnd: 30 });
  assert.deepEqual([clip.status, clip.trim, h.video.cuts], ['scored', null, []]);
});

test('a pick that is too long or past the end is found once the file is open', async (t) => {
  const h = await withApp(t);
  for (const [seconds, extra, message] of [
    [100, {}, /60 seconds or shorter/],
    [100, { trimStart: 10 }, /60 seconds or shorter/], // no end, so only the worker can tell
    [10, { trimStart: 20 }, /past the end/],
    [10, { trimStart: 20, trimEnd: 25 }, /past the end/],
  ] as const) {
    const clip = await h.feed(unique({ seconds }), null, extra);
    assert.equal(clip.status, 'unscorable', JSON.stringify(extra));
    assert.match(clip.message, message);
  }
  assert.equal(h.analyzer.calls, 0);
});

test('kept parts are worked out from the request and the real length', () => {
  const part = (trim_start, trim_end, length) => keptPart({ trim_start, trim_end }, length);
  assert.deepEqual(part(null, null, 90), { start: 0, end: 90, whole: true });
  assert.deepEqual(part(5, null, 30), { start: 5, end: 30, whole: false });
  assert.deepEqual(part(null, 20, 30), { start: 0, end: 20, whole: false });
  assert.deepEqual(part(0.02, 29.99, 30), { start: 0.02, end: 29.99, whole: true });
});

test('the models name the clip, and their category picks the examples', async (t) => {
  const h = await withApp(t);
  h.analyzer.analyzeClip = judged([
    answer('gemini', { frequencyClass: 'extreme', eventType: 'Higher guess' }),
    answer('twelvelabs', { eventType: 'Owl catching\u0007 a fish\u001b[31m' }),
  ]);
  const clip = await h.feed(unique(), 'ana');
  // The score leans to the lower class, and so does the name.
  assert.deepEqual([clip.title, clip.titleSource], ['Owl catching  a fish [31m', 'model']);
  assert.deepEqual([clip.category, clip.receipt.category, clip.receipt.baseline.category], ['Wildlife', 'Wildlife', 'Wildlife']);

  h.analyzer.analyzeClip = judged([answer('gemini', { frequencyClass: 'common' }), answer('twelvelabs', { category: 'Weather' })]);
  const split = await h.feed(unique(), 'ana');
  assert.deepEqual([split.status, split.title, split.titleSource, split.category], ['needs_review', null, null, 'Wildlife']);

  // A title the owner typed is not replaced.
  h.analyzer.analyzeClip = judged([answer('gemini'), answer('twelvelabs')]);
  const typed = await h.submit(unique(), null, { title: 'My own words' });
  assert.deepEqual([typed.title, typed.titleSource], ['My own words', 'owner']);

  assert.equal(modelTitle({ agreement: 'single', models: [answer('gemini')] }), null);
  assert.equal(modelTitle(null), null);
  assert.equal(modelTitle({ agreement: 'exact', models: [answer('gemini', { confidence: 0.6 }), answer('twelvelabs', { confidence: 0.9 })] }), 'twelvelabs event');
});

test('a video link and a still frame are for the owner only', async (t) => {
  const h = await withApp(t);
  const clip = await h.feed(unique(), 'ana');
  assert.equal(clip.stillUrl, `http://api.test/api/clips/${clip.id}/still`);
  assert.deepEqual([clip.isOwner, h.video.stills], [true, 1]);
  const still = await h.api().get(`/api/clips/${clip.id}/still`).set('X-Test-User', 'ana').buffer(true).expect(200);
  assert.equal(still.headers['content-type'], 'image/jpeg');
  assert.equal(still.headers['cache-control'], 'private, no-store');
  assert.equal(still.headers['cross-origin-resource-policy'], 'same-site');
  assert.equal(still.body.toString(), 'a jpeg');

  for (const user of ['ben', null]) {
    const view = await h.view(clip.id, user);
    assert.deepEqual([view.isOwner, view.stillUrl], [false, null]);
    await h.api().get(`/api/clips/${clip.id}/still`).set(user ? { 'X-Test-User': user } : {}).expect(404);
  }
  // A clip with no owner has no owner, whoever asks.
  const loose = await h.feed(unique());
  assert.deepEqual([loose.isOwner, loose.stillUrl], [false, null]);
  await h.api().get(`/api/clips/${loose.id}/still`).set('X-Test-User', 'ana').expect(404);
});

test('a bucket still is a short signed link', async (t) => {
  const h = await withApp(t);
  const clip = await h.feed(unique(), 'ana');
  h.storage.presignGet = async (key) => ({ url: `https://bucket.test/${key}?signed`, expiresInSeconds: 300 });
  const view = await h.view(clip.id, 'ana');
  assert.match(view.stillUrl, /^https:\/\/bucket\.test\/stills\/[0-9a-f-]{36}\.jpg\?signed$/);
  const res = await h.api().get(`/api/clips/${clip.id}/still`).set('X-Test-User', 'ana').expect(302);
  assert.equal(res.headers.location, view.stillUrl);
});

test('the test sign-in header works only where it was turned on', async (t) => {
  const h = await withApp(t, { testUserHeader: false });
  const clip = await h.submit(unique(), newWallet());
  await h.db.query(`UPDATE clips SET user_id = 'ana' WHERE id = $1`, [clip.id]);
  assert.equal((await h.view(clip.id, 'ana')).isOwner, false);
  assert.throws(() => createApp({
    config: { ...h.config, env: 'production' }, db: h.db, storage: h.storage, analyzer: h.analyzer, payoutDriver: h.driver,
    pipelineOptions: { work: false }, testUserHeader: true,
  }), /tests only/);
});

test('the wallet on a paid clip is shown to its owner and nobody else', async (t) => {
  const h = await withApp(t);
  const wallet = newWallet();
  const { id } = await h.submit(unique(), wallet);
  const paid = (await h.claim(id, wallet)).body.claim;
  assert.equal(paid.walletAddress, wallet.publicKey.toBase58());
  const { userId } = await h.account(wallet);
  assert.equal((await h.view(id, userId)).claim.walletAddress, wallet.publicKey.toBase58());
  for (const user of ['ben', null]) {
    const { claim } = await h.view(id, user);
    assert.deepEqual([claim.walletAddress, claim.signature, claim.explorerUrl], [null, paid.signature, paid.explorerUrl]);
    assert.ok(!JSON.stringify(claim).includes(wallet.publicKey.toBase58()));
  }
});

test('chewStage follows the real stages', async (t) => {
  const h = await withApp(t);
  const gate = () => { let open; const wait = new Promise((resolve) => { open = resolve; }); return { open, wait }; };
  const [still, hashes, models] = [gate(), gate(), gate()];
  const real = { still: h.video.still, frameHashes: h.analyzer.frameHashes };
  h.video.still = async (input, output) => { await still.wait; return real.still(input, output); };
  h.analyzer.frameHashes = async (filePath) => { await hashes.wait; return real.frameHashes(filePath); };
  h.analyzer.gate = models.wait;
  const id = await h.uploadInParts(unique());
  await h.score(id, 'ana').expect(202);
  const stage = async () => (await h.view(id)).chewStage;

  await waitFor(async () => (await row(h, id)).stages.storage === 'running');
  assert.equal(await stage(), 'reading_frames');
  still.open();
  await waitFor(async () => (await row(h, id)).stages.gemini === 'running');
  assert.equal(await stage(), 'hunting_copies');
  hashes.open();
  await waitFor(async () => (await row(h, id)).stages.fingerprint === 'done');
  assert.equal(await stage(), 'weighing_odds');
  models.open();
  await h.services().pipeline.idle();
  assert.equal(await stage(), null);
});

test('a clip is still scored when no still frame can be made', async (t) => {
  const h = await withApp(t);
  h.video.still = async () => { throw new Error('no picture'); };
  const clip = await h.feed(unique(), 'ana');
  assert.deepEqual([clip.status, clip.stillUrl], ['scored', null]);
});

test('a refused clip keeps neither its video nor its still', async (t) => {
  const h = await withApp(t);
  const spec = unique();
  await h.feed(spec, 'ana');
  const copy = await h.feed(spec, 'ben');
  assert.deepEqual([copy.status, copy.stillUrl], ['duplicate', null]);
  assert.equal(fs.readdirSync(path.join(h.config.localObjectsDir, 'stills')).length, 1);
});

test('the daily limits cover accounts as well as addresses', async (t) => {
  const h = await withApp(t, { tweak: (config) => { config.limits.clipsPerWalletPerDay = 2; config.limits.clipsPerIpPerDay = 4; } });
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(await h.uploadInParts(unique(), 'ana'));
  const results = await Promise.all(ids.map((id) => h.score(id, 'ana')));
  assert.deepEqual(results.map((res) => res.status).sort(), [202, 202, 429, 429]);
  await h.score(await h.uploadInParts(unique(), 'ben'), 'ben').expect(202);
  await h.score(await h.uploadInParts(unique()), null).expect(202);
  assert.equal(code(await h.score(await h.uploadInParts(unique()), null).expect(429)), 'daily_limit_reached');
  h.advance(DAY + 1000);
  await h.score(await h.uploadInParts(unique(), 'ana'), 'ana').expect(202);
});

test('unfinished uploads and old stills are removed by retention', async (t) => {
  const h = await withApp(t, { tweak: smallParts });
  const bytes = sized(250);
  const { body } = await h.start(bytes.length).expect(201);
  await h.putPart(body.parts[0], chunk(bytes, body, 1)).expect(200);
  const clip = await h.feed(unique(), 'ana');
  assert.equal(openUploads(h).length, 1);

  h.advance(2 * DAY);
  assert.equal(await h.services().runRetention(), 1);
  assert.deepEqual(openUploads(h), []);
  assert.equal((await row(h, body.clipId)).upload_id, null);
  assert.equal(code(await h.api().get(`/api/uploads/${body.clipId}`).expect(409)), 'upload_missing');
  assert.equal(code(await h.complete(body.clipId).expect(409)), 'upload_missing');
  // A part that arrives late does not bring the upload back.
  assert.equal((await h.putPart(body.parts[1], chunk(bytes, body, 2))).status, 404);
  assert.deepEqual(openUploads(h), []);

  h.advance(29 * DAY);
  assert.equal(await h.services().runRetention(), 1);
  assert.deepEqual(fs.readdirSync(path.join(h.config.localObjectsDir, 'stills')), []);
  const after = await h.view(clip.id, 'ana');
  assert.deepEqual([after.score, after.stillUrl], [9, null]);
});

test('an upload still listed as open after the file arrived is closed when it is scored', async (t) => {
  const h = await withApp(t);
  const bytes = sized(200);
  const { body } = await h.start(bytes.length).expect(201);
  await h.putPart(body.parts[0], bytes).expect(200);
  // As if the server stopped between joining the parts and saying so.
  const { upload_id: uploadId, storage_key: key } = await row(h, body.clipId);
  await h.storage.completeMultipart(key, uploadId, await h.storage.listParts(key, uploadId));
  await h.score(body.clipId).expect(202);
  assert.deepEqual([(await row(h, body.clipId)).upload_id, openUploads(h)], [null, []]);
});

test('hourly limits are counted in the database, across servers and restarts', async (t) => {
  const h = await withApp(t, { rateLimits: true });
  const second = createApp({
    config: h.config, db: h.db, storage: h.storage, analyzer: h.analyzer, payoutDriver: h.driver,
    clock: h.clock, pipelineOptions: { work: false }, logger: stubLogger(),
  });
  const from = (app, ip = '203.0.113.9') => request(app).post('/api/feedback').set('X-Forwarded-For', `${ip}, 172.64.0.1`).send({});
  for (let i = 0; i < 20; i++) await from(i % 2 ? h.app : second).expect(400);
  assert.equal(code(await from(second).expect(429)), 'rate_limited');
  h.restart();
  assert.equal(code(await from(h.app).expect(429)), 'rate_limited');
  await from(h.app, '203.0.113.10').expect(400);
  await h.api().post('/api/uploads').set('X-Forwarded-For', '203.0.113.9, 172.64.0.1').send({ contentType: 'video/mp4', size: 5 }).expect(201);

  const { rows } = await h.db.query(`SELECT * FROM request_limits WHERE name = 'feedback' ORDER BY hits`);
  assert.deepEqual(rows.map((r) => r.hits), [1, 22]);
  assert.ok(rows.every((r) => /^[0-9a-f]{64}$/.test(r.client_hash)));

  h.advance(HOUR + 1000);
  await from(h.app).expect(400);
  h.advance(HOUR + 1000);
  await h.services().runRetention();
  assert.equal((await h.db.query('SELECT * FROM request_limits')).rows.length, 0);
});

test('a job that runs again trims to the same part', async (t) => {
  const h = await withApp(t, { work: false });
  const id = await h.uploadInParts(unique({ seconds: 100 }));
  await h.score(id, null, { trimStart: 5, trimEnd: 15 }).expect(202);
  await h.db.query(`UPDATE clips SET attempts = 1 WHERE id = $1`, [id]);
  const worker = createPipeline({
    db: h.db, storage: h.storage, analyzer: h.analyzer, video: h.video, config: h.config, clock: h.clock, logger: { error() {} }, pollMs: 0,
  });
  t.after(() => worker.stop());
  await worker.idle();
  assert.deepEqual((await h.view(id)).trim, { start: 5, end: 15 });
  assert.deepEqual(readSpec(path.join(h.config.localObjectsDir, (await row(h, id)).storage_key)).seconds, 10);
});

// ---- only the part that was picked is kept -----------------------------------

const videos = (h) => {
  const dir = path.join(h.config.localObjectsDir, 'clips');
  return fs.existsSync(dir) ? fs.readdirSync(dir).map((name) => `clips/${name}`) : [];
};
const stored = (h, key) => path.join(h.config.localObjectsDir, key);
const gate = () => { let open; const wait = new Promise((resolve) => { open = resolve; }); return { open, wait }; };

// A worker of its own, for a harness made with `work: false`.
function worker(t, h) {
  const w = createPipeline({
    db: h.db, storage: h.storage, analyzer: h.analyzer, video: h.video, config: h.config, clock: h.clock, logger: { error() {} }, pollMs: 0,
  });
  t.after(() => w.stop());
  return w;
}

test('the cut file takes the original\'s place and the original is deleted', async (t) => {
  const h = await withApp(t);
  const id = await h.uploadInParts(unique({ seconds: 100 }), 'ana');
  const before = await row(h, id);
  await h.score(id, 'ana', { trimStart: 10, trimEnd: 40 }).expect(202);
  await h.services().pipeline.idle();
  const after = await row(h, id);

  assert.notEqual(after.storage_key, before.storage_key);
  assert.deepEqual(videos(h), [after.storage_key], 'the original is gone');
  assert.equal(after.trim_applied, true);
  assert.equal(after.size_bytes, fs.statSync(stored(h, after.storage_key)).size);
  assert.equal(after.content_type, 'video/mp4');
  assert.equal(after.sha256, await h.analyzer.sha256File(stored(h, after.storage_key)));
  assert.equal(readSpec(stored(h, after.storage_key)).seconds, 30);
  assert.deepEqual([(await h.view(id)).trim, (await h.view(id)).durationSeconds], [{ start: 10, end: 40 }, 30]);

  // A link that still works can put the original back. It is deleted again once
  // no link can.
  fs.writeFileSync(stored(h, before.storage_key), 'back again');
  await h.services().runRetention();
  assert.equal(videos(h).length, 2, 'links may still be alive');
  h.advance(HOUR + 1000);
  await h.services().runRetention();
  assert.deepEqual(videos(h), [after.storage_key]);
  assert.equal((await row(h, id)).spare_key, null);
  h.advance(31 * DAY);
  await h.services().runRetention();
  assert.deepEqual(videos(h), []);
});

test('a job retried after the swap does not trim again', async (t) => {
  const h = await withApp(t, { work: false });
  const id = await h.uploadInParts(unique({ seconds: 100 }), 'ana');
  await h.score(id, 'ana', { trimStart: 5, trimEnd: 25 }).expect(202);
  // The first worker stops answering while the models work.
  const models = gate();
  h.analyzer.gate = models.wait;
  const first = worker(t, h);
  first.start();
  await waitFor(() => h.analyzer.calls === 1);
  await first.stop(0);
  const swapped = await row(h, id);
  assert.equal(swapped.trim_applied, true);

  h.analyzer.gate = null;
  h.advance(91_000);
  await worker(t, h).idle();
  models.open();
  await first.stop(5_000);

  const clip = await h.view(id, 'ana');
  assert.deepEqual([clip.status, clip.trim, clip.durationSeconds], ['scored', { start: 5, end: 25 }, 20]);
  assert.equal(h.video.cuts.length, 1);
  assert.equal((await row(h, id)).storage_key, swapped.storage_key);
  assert.deepEqual(videos(h), [swapped.storage_key]);
  assert.ok(clip.stillUrl);
});

test('a job that stops between writing the cut file and the swap leaves nothing behind', async (t) => {
  const h = await withApp(t, { work: false });
  const id = await h.uploadInParts(unique({ seconds: 100 }), 'ana');
  const original = (await row(h, id)).storage_key;
  await h.score(id, 'ana', { trimStart: 5, trimEnd: 25 }).expect(202);
  const written = gate();
  const { put } = h.storage;
  let held = false;
  h.storage.put = async (key, filePath) => {
    await put(key, filePath);
    if (key.startsWith('clips/') && !held) { held = true; await written.wait; }
  };
  const first = worker(t, h);
  first.start();
  await waitFor(() => held);
  await first.stop(0);
  const noted = await row(h, id);
  assert.deepEqual([noted.storage_key, noted.trim_applied], [original, false]);
  assert.ok(videos(h).includes(noted.spare_key), 'the unfinished cut is on record');

  h.advance(91_000);
  await worker(t, h).idle();
  written.open();
  await first.stop(5_000);
  const after = await row(h, id);
  assert.deepEqual([after.status, after.trim_applied], ['scored', true]);
  assert.deepEqual(videos(h), [after.storage_key]);
});

test('when the cut fails the original is not kept', async (t) => {
  const h = await withApp(t);
  h.video.trim = async () => { throw Object.assign(new Error('cannot'), { code: 'not_a_video' }); };
  const clip = await h.feed(unique({ seconds: 100 }), 'ana', { trimStart: 5, trimEnd: 25 });
  assert.equal(clip.status, 'unscorable');
  assert.deepEqual(videos(h), []);
});

// ---- one video, one score ---------------------------------------------------

const KEY_A = 'a'.repeat(64);
const KEY_B = 'b'.repeat(64);
const refused = (clip) => [clip.status, clip.duplicate, clip.score];
const AS_SOURCE = ['duplicate', { kind: 'source', similarity: 1 }, null];

test('two server-trimmed picks from one upload are scored once', async (t) => {
  const h = await withApp(t);
  const long = unique({ seconds: 300 });
  const first = await h.feed(long, 'ana', { trimStart: 0, trimEnd: 30 });
  const second = await h.feed(long, 'ana', { trimStart: 100, trimEnd: 130 });
  assert.equal(first.status, 'scored');
  assert.deepEqual(refused(second), AS_SOURCE);
  assert.match(second.message, /Another clip from this video/);
  // Refused before any AI, and before the cut.
  assert.deepEqual([h.analyzer.calls, h.video.cuts.length], [1, 1]);
  assert.equal(videos(h).length, 1);
});

test('two browser-trimmed uploads from one video are scored once', async (t) => {
  const h = await withApp(t);
  const first = await h.feed(unique(), 'ana', { sourceKey: KEY_A });
  const second = await h.feed(unique(), 'ben', { sourceKey: KEY_A });
  assert.equal(first.status, 'scored');
  assert.deepEqual(refused(second), AS_SOURCE);
  assert.equal(h.analyzer.calls, 1);
  assert.equal((await row(h, first.id)).source_key, KEY_A);
});

test('a made-up sourceKey does not get one upload scored twice', async (t) => {
  const h = await withApp(t);
  const long = unique({ seconds: 300 });
  await h.feed(long, 'ana', { trimStart: 0, trimEnd: 30, sourceKey: KEY_A });
  const second = await h.feed(long, 'ana', { trimStart: 100, trimEnd: 130, sourceKey: KEY_B });
  assert.deepEqual(refused(second), AS_SOURCE);
  assert.equal(h.analyzer.calls, 1);
});

test('the browser\'s name for a video and the server\'s are compared with each other', async (t) => {
  const h = await withApp(t);
  const nameOf = async (spec) => {
    const id = await h.uploadInParts(spec);
    return sourceKey(h.storage, (await row(h, id)).storage_key);
  };
  // Cut by the server first, then by the browser.
  const long = unique({ seconds: 300 });
  const key = await nameOf(long);
  await h.feed(long, 'ana', { trimStart: 0, trimEnd: 30 });
  assert.deepEqual(refused(await h.feed(unique(), 'ana', { sourceKey: key })), AS_SOURCE);
  // Cut by the browser first, then by the server.
  const other = unique({ seconds: 300 });
  const otherKey = await nameOf(other);
  await h.feed(unique(), 'ana', { sourceKey: otherKey });
  assert.deepEqual(refused(await h.feed(other, 'ana', { trimStart: 0, trimEnd: 30 })), AS_SOURCE);
});

test('different videos are each scored', async (t) => {
  const h = await withApp(t);
  for (const clip of [
    await h.feed(unique(), 'ana'),
    await h.feed(unique(), 'ana', { sourceKey: KEY_A }),
    await h.feed(unique(), 'ana', { sourceKey: KEY_B }),
  ]) assert.equal(clip.status, 'scored');
});

test('only a verdict, or one on its way, holds a video', async (t) => {
  const h = await withApp(t);
  for (const [first, allowed] of [
    [{ crash: true }, true], // error
    [{ outcome: 'unscorable' }, true],
    [{ outcome: 'needs_review', agreement: 'single' }, true], // one judge missing: try again
    [{ outcome: 'needs_review', agreement: 'conflict' }, false],
    [{ scoreX10: 20 }, false],
  ] as const) {
    const key = createHash('sha256').update(JSON.stringify(first)).digest('hex');
    await h.feed(unique(first), 'ana', { sourceKey: key });
    const second = await h.feed(unique(), 'ana', { sourceKey: key });
    assert.equal(second.status, allowed ? 'scored' : 'duplicate', JSON.stringify(first));
  }
});

test('two picks processed at the same moment: one is scored', async (t) => {
  const h = await withApp(t, { work: false });
  const long = unique({ seconds: 300 });
  const ids = [await h.uploadInParts(long), await h.uploadInParts(long)];
  await h.score(ids[0], null, { trimStart: 0, trimEnd: 30 }).expect(202);
  await h.score(ids[1], null, { trimStart: 100, trimEnd: 130 }).expect(202);
  const models = gate();
  h.analyzer.gate = models.wait;
  const [a, b] = [worker(t, h), worker(t, h)];
  a.start();
  b.start();
  await waitFor(async () => (await Promise.all(ids.map((id) => row(h, id)))).some((r) => r.status === 'duplicate'));
  models.open();
  await Promise.all([a.idle(), b.idle()]);
  assert.deepEqual((await Promise.all(ids.map((id) => h.view(id)))).map((c) => c.status).sort(), ['duplicate', 'scored']);
  assert.equal(h.analyzer.calls, 1);
});

test('a demo clip does not hold its video', async (t) => {
  const h = await withApp(t);
  const spec = unique();
  await h.submit(spec, null);
  assert.equal((await h.feed(spec, 'ana')).status, 'scored');
});

test('a person cannot approve a held clip whose video was scored since', async (t) => {
  const h = await withApp(t);
  const held = await h.feed(unique({ outcome: 'needs_review', agreement: 'single' }), 'ana', { sourceKey: KEY_A });
  await h.feed(unique(), 'ana', { sourceKey: KEY_A });
  const review = createReview({
    db: h.db, storage: h.storage, config: h.config, matcher: { similarity: h.analyzer.similarity, threshold: 0.9 }, clock: h.clock,
  });
  await assert.rejects(review.approve(held.id, '8'), { code: 'duplicate' });
});

test('sourceKey must be 64 lowercase hex characters, or nothing', async (t) => {
  const h = await withApp(t);
  const id = await h.uploadInParts(unique());
  for (const sourceKey of ['', 'A'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), `${'a'.repeat(63)}g`, 5, [KEY_A], { toString: 1 }]) {
    await h.score(id, null, { sourceKey }).expect(400);
  }
  await h.score(id, null, { sourceKey: null }).expect(202);
});
