// The flash check, the example import and the admin command line.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { detectFlashes } from '../src/watch/flashes.ts';
import { inEvalSet } from '../src/watch/manifest.ts';
import { importExample } from '../src/watch/examples.ts';
import { openDatabase } from '../src/db/index.ts';
import { migrate } from '../src/db/migrate.ts';
import { sha256File } from '../src/scoring/fingerprint.ts';
import { lumClip, phoneClip, watchHarness } from './helpers/watch.ts';
import { createHarness, unique } from './helpers/app.ts';

const run = promisify(execFile);
const backend = path.join(import.meta.dirname, '..');

test('flashing is found, calm video and single cuts are not', async () => {
  const flashes = (name, expression) => detectFlashes(lumClip(name, expression));
  assert.equal(await flashes('strobe.mp4', 'if(lt(mod(N,6),3),235,16)'), true, '5 flashes a second');
  assert.equal(await flashes('two.mp4', 'if(lt(mod(N,15),7),235,16)'), true, '2 flashes, 4 swings, a second');
  assert.equal(await flashes('quarter.mp4', 'if(lt(X,W/2)*lt(Y,H/2)*lt(mod(N,6),3),235,16)'), true, 'a quarter of the picture');
  assert.equal(await flashes('slow.mp4', 'if(lt(mod(N,30),15),235,16)'), false, 'one flash a second');
  assert.equal(await flashes('cut.mp4', 'if(lt(N,45),16,235)'), false, 'one cut');
  assert.equal(await flashes('dim.mp4', 'if(lt(mod(N,6),3),60,40)'), false, 'a faint flicker');
  assert.equal(await flashes('corner.mp4', 'if(lt(X,30)*lt(Y,15)*lt(mod(N,6),3),235,16)'), false, 'a tiny light');
  assert.equal(await detectFlashes(phoneClip()), false);
});

test('the pipeline marks a new clip, and the feed says so', async (t) => {
  const h = await watchHarness(t, { video: undefined, analyzer: await realFileAnalyzer() });
  const [owner, boss] = [await h.person('flasher'), await h.admin()];
  const bytes = fs.readFileSync(lumClip('strobe.mp4', 'if(lt(mod(N,6),3),235,16)'));
  const { body } = await owner.client.post('/api/uploads').send({ contentType: 'video/mp4', size: bytes.length }).expect(201);
  const id = body.clipId;
  await h.putPart(body.parts[0], bytes).expect(200);
  await owner.client.post(`/api/uploads/${id}/complete`).expect(200);
  await owner.client.post(`/api/clips/${id}/score`).send({ confirmed: true }).expect(202);
  await h.idle();
  const { rows: [clip] } = await h.db.query('SELECT status, flashes, score_x10 FROM clips WHERE id = $1', [id]);
  assert.deepEqual(clip, { status: 'scored', flashes: true, score_x10: 90 });
  await h.ask(owner.client, id).expect(202);
  await h.approve(boss, id).expect(200);
  await h.idle();
  assert.equal((await h.feed()).items[0].flashes, true);
});

// Real files, pretend models.
async function realFileAnalyzer() {
  const fingerprint = await import('../src/scoring/fingerprint.ts');
  return {
    ...fingerprint,
    async analyzeClip() {
      return { outcome: 'scored', scoreX10: 90, receipt: { scoringVersion: 'test', models: [], agreement: 'exact', steps: [] }, message: null };
    },
  };
}

test('an example is scored, credited, live and never paid; the test set is refused', async (t) => {
  const h = await watchHarness(t, { analyzer: await realFileAnalyzer(), video: undefined, sharingOpen: false });
  const deps = { db: h.db, storage: h.storage, config: h.config, clock: h.clock, pipeline: h.services().pipeline };
  const input = { file: phoneClip(), title: 'Aurora', credit: 'Ada Lovelace', licence: 'CC BY 4.0', source: 'https://example.org/aurora', kind: 'Astronomical' };

  const manifest = path.join(h.root, 'manifest.csv');
  fs.writeFileSync(manifest, `id,page_url,file_url,sha256\nc01,https://example.org/tested,x,${await sha256File(phoneClip())}\n`);
  await assert.rejects(importExample({ ...deps, manifest }, input), /eval\/manifest\.csv/);
  await assert.rejects(importExample(deps, { ...input, source: 'https://commons.wikimedia.org/wiki/File:Typing_example.ogv' }), /eval\/manifest\.csv/);
  assert.equal(inEvalSet({ sha256: '2e15b7d8cd841e7ab8a63668481c33e09fa22804f752003910ac0b2592063397' }), true);
  assert.equal(inEvalSet({ source: 'https://commons.wikimedia.org' }), false);
  assert.equal((await h.db.query('SELECT * FROM clips')).rows.length, 0);
  await assert.rejects(importExample(deps, { ...input, credit: '' }), /credit/);
  await assert.rejects(importExample(deps, { ...input, source: 'my hard drive' }), /web address/);

  const id = await importExample(deps, input);
  await h.idle();
  await h.services().pipeline.sweep();
  await h.idle();
  const { rows: [clip] } = await h.db.query('SELECT * FROM clips WHERE id = $1', [id]);
  assert.deepEqual([clip.status, clip.is_example, clip.user_id, clip.payout_lamports], ['scored', true, null, 0]);
  assert.match(clip.payout_reason, /never paid/);
  const [item] = (await h.feed()).items;
  assert.equal(item.isExample, true);
  assert.deepEqual(item.credit, { author: 'Ada Lovelace', licence: 'CC BY 4.0', sourceUrl: 'https://example.org/aurora' });
});

test('an example the models cannot settle goes live once a person scores it, still unpaid', async (t) => {
  const h = await createHarness({ tweak: (c) => { c.watch = { sharesPerDay: 5 }; c.limits.maxClipBytes = 1e7; }, analyzer: null });
  t.after(() => h.close());
  const spec = path.join(h.root, 'example.mp4');
  fs.writeFileSync(spec, JSON.stringify(unique({ outcome: 'needs_review' })));
  const id = await importExample(
    { db: h.db, storage: h.storage, config: h.config, clock: h.clock, pipeline: h.services().pipeline },
    { file: spec, title: 'T', credit: 'C', licence: 'CC0', source: 'https://example.org/x' },
  );
  await h.services().pipeline.idle();
  const { createReview } = await import('../src/clips/review.ts');
  const review = createReview({ db: h.db, storage: h.storage, config: h.config, matcher: { similarity: h.analyzer.similarity, threshold: 0.9 } });
  const clip = await review.approve(id, '9.0');
  assert.deepEqual([clip.status, clip.payout_lamports], ['scored', 0]);
});

test('npm run example and npm run admin work from the command line', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipchain-test-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pglite = path.join(dir, 'pglite');
  // A port nothing listens on, so the tools do not take a server to be running.
  const env = { ...process.env, DATABASE_URL: '', PGLITE_DIR: pglite, PORT: '1', NODE_ENV: 'development', S3_BUCKET: '', S3_PUBLIC_BUCKET: '', SHARING_OPEN: '', WATCH_OPEN: '' };
  const cli = (script, ...args) => run(process.execPath, [`src/cli/${script}.ts`, ...args], { cwd: backend, env });

  const db = await openDatabase({ pgliteDir: pglite });
  await migrate(db);
  await db.query(`INSERT INTO users (id, name, email, email_verified, handle) VALUES ('u1', '', 'boss@example.org', true, 'boss')`);
  await db.query(`INSERT INTO users (id, name, email, email_verified, handle) VALUES ('u2', '', 'unproven@example.org', false, 'other')`);
  await db.close();

  assert.match((await cli('admin', 'grant', 'Boss@Example.org')).stdout, /now an admin/);
  await assert.rejects(cli('admin', 'grant', 'unproven@example.org'), /No account/);
  await assert.rejects(cli('admin', 'grant', 'nobody'), /No account/);
  await assert.rejects(cli('admin', 'promote', 'boss'));
  const roles = async () => {
    const open = await openDatabase({ pgliteDir: pglite });
    const out = (await open.query('SELECT role FROM users ORDER BY id')).rows.map((r) => r.role);
    await open.close();
    return out;
  };
  assert.deepEqual(await roles(), ['admin', 'user']);
  await cli('admin', 'revoke', 'boss');
  assert.deepEqual(await roles(), ['user', 'user']);

  // The manifest's page address is refused before anything is stored or scored.
  await assert.rejects(cli('example', phoneClip(), '--title', 'T', '--credit', 'C', '--licence', 'CC0',
    '--source', 'https://commons.wikimedia.org/wiki/File:Typing_example.ogv'), /must never appear in Watch/);
  assert.match((await cli('example').catch((err) => err)).stdout, /openly licensed/);
});
