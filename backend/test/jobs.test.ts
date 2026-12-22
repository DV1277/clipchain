import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness, newWallet, unique } from './helpers/app.ts';
import { createPipeline } from '../src/clips/pipeline.ts';

const quiet = { error() {} };
const jobs = async (h) => (await h.db.query(`SELECT state, attempts FROM jobs ORDER BY id`)).rows;

// A worker process that shares the database with the API.
function worker(h) {
  return createPipeline({
    db: h.db, storage: h.storage, analyzer: h.analyzer, config: h.config, clock: h.clock, logger: quiet, pollMs: 0,
  });
}

test('an API without a worker only queues the clip, and a worker scores it', async (t) => {
  const h = await createHarness({ work: false });
  t.after(() => h.close());
  const id = await h.upload(unique({ scoreX10: 80 }));
  await h.process(id, newWallet()).expect(202);
  assert.equal((await h.getClip(id)).status, 'processing');
  assert.deepEqual(await jobs(h), [{ state: 'waiting', attempts: 0 }]);

  const w = worker(h);
  t.after(() => w.stop());
  await w.idle();
  assert.equal((await h.getClip(id)).score, 8);
  assert.deepEqual(await jobs(h), [{ state: 'done', attempts: 1 }]);
});

test('a job held by a worker that died is taken over once its lease runs out', async (t) => {
  const h = await createHarness({ work: false });
  t.after(() => h.close());
  const id = await h.upload(unique({ scoreX10: 70 }));
  await h.process(id, newWallet()).expect(202);
  // Another worker took the job and then vanished mid-clip.
  await h.db.query(`UPDATE jobs SET state = 'running', attempts = 1, locked_until = $1`, [new Date(h.clock().getTime() + 90_000)]);
  await h.db.query(`UPDATE clips SET attempts = 1 WHERE id = $1`, [id]);

  const w = worker(h);
  t.after(() => w.stop());
  await w.stop(0); // nothing may be taken while the lease holds
  w.start();
  await new Promise((resolve) => { setTimeout(resolve, 50); });
  assert.equal((await h.getClip(id)).status, 'processing');

  h.advance(91_000);
  await w.idle();
  const clip = await h.getClip(id);
  assert.equal(clip.status, 'scored');
  assert.deepEqual(await jobs(h), [{ state: 'done', attempts: 2 }]);
});

test('two workers never take the same job', async (t) => {
  const h = await createHarness({ work: false });
  t.after(() => h.close());
  const wallet = newWallet();
  const ids = [];
  for (let i = 0; i < 4; i++) {
    const id = await h.upload(unique({ scoreX10: 60 + i }));
    await h.process(id, wallet).expect(202);
    ids.push(id);
  }
  const [a, b] = [worker(h), worker(h)];
  t.after(async () => { await a.stop(); await b.stop(); });
  await Promise.all([a.idle(), b.idle()]);
  const rows = await jobs(h);
  assert.equal(rows.length, 4);
  assert.ok(rows.every((r) => r.state === 'done' && r.attempts === 1));
  for (const id of ids) assert.equal((await h.getClip(id)).status, 'scored');
});
