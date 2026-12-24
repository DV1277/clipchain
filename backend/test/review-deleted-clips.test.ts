// A clip can be deleted while it is being processed. Whatever the worker does
// after that, no file of the clip stays stored and no model is paid for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createAuthHarness } from './helpers/auth.ts';
import { unique } from './helpers/app.ts';

const TRIM = { trimStart: 2, trimEnd: 5 };

// Every file in storage, parts of unfinished uploads included.
const stored = (h): string[] => (fs.readdirSync(h.config.localObjectsDir, { recursive: true }) as string[])
  .filter((name) => fs.statSync(path.join(h.config.localObjectsDir, name)).isFile());

async function setup(t, options = {}) {
  const h = await createAuthHarness(options);
  t.after(() => h.close());
  const client = h.browser();
  await h.signInWallet(client);
  return { h, client };
}

// Uploaded and sent to be scored.
async function submit(h, client, trim: object = {}) {
  const bytes = Buffer.from(JSON.stringify(unique({ seconds: 10 })));
  const { body } = await client.post('/api/uploads').send({ contentType: 'video/mp4', size: bytes.length }).expect(201);
  await h.putPart(body.parts[0], bytes).expect(200);
  await client.post(`/api/uploads/${body.clipId}/complete`).expect(200);
  await client.post(`/api/clips/${body.clipId}/score`).send({ confirmed: true, ...trim }).expect(202);
  return body.clipId as string;
}

// Runs `step` once, the first time `name` of `object` is called for `when`,
// before or after the real thing.
function during(object, name: string, step: () => Promise<unknown>, { when = (..._args) => true, after = false }: { when?: (...args: unknown[]) => boolean; after?: boolean } = {}) {
  const real = object[name];
  object[name] = async (...args) => {
    if (!when(...args)) return real(...args);
    object[name] = real;
    if (!after) await step();
    const result = await real(...args);
    if (after) await step();
    return result;
  };
}

const video = (_key, _file, type) => type === 'video/mp4';
const still = (_key, _file, type) => type === 'image/jpeg';

const STEPS: { name: string; trim?: object; hook: (h, step) => void }[] = [
  { name: 'the cut', trim: TRIM, hook: (h, step) => during(h.video, 'trim', step) },
  { name: 'the upload of the cut file, before it lands', trim: TRIM, hook: (h, step) => during(h.storage, 'put', step, { when: video }) },
  { name: 'the upload of the cut file, after it lands', trim: TRIM, hook: (h, step) => during(h.storage, 'put', step, { when: video, after: true }) },
  { name: 'the still of a trimmed clip', trim: TRIM, hook: (h, step) => during(h.video, 'still', step) },
  { name: 'the still of an untrimmed clip', hook: (h, step) => during(h.video, 'still', step) },
  { name: 'the upload of the still', hook: (h, step) => during(h.storage, 'put', step, { when: still, after: true }) },
];

for (const { name, trim, hook } of STEPS) {
  test(`deleted during ${name}: nothing is left stored and no model is called`, async (t) => {
    const { h, client } = await setup(t);
    let id: string;
    hook(h, () => client.delete(`/api/clips/${id}`).expect(200));
    const bytes = Buffer.from(JSON.stringify(unique({ seconds: 10 })));
    const { body } = await client.post('/api/uploads').send({ contentType: 'video/mp4', size: bytes.length }).expect(201);
    id = body.clipId;
    await h.putPart(body.parts[0], bytes).expect(200);
    await client.post(`/api/uploads/${id}/complete`).expect(200);
    await client.post(`/api/clips/${id}/score`).send({ confirmed: true, ...trim }).expect(202);
    await h.services().pipeline.idle();

    assert.deepEqual(stored(h), []);
    assert.equal(h.analyzer.calls, 0);
    const [row] = await h.rows('SELECT still_key, storage_deleted_at FROM clips WHERE id = $1', [id]);
    assert.equal(row.still_key, null);
    assert.ok(row.storage_deleted_at);
  });
}

test('the account is deleted during the cut: nothing is left stored', async (t) => {
  const { h, client } = await setup(t);
  during(h.video, 'trim', () => client.delete('/api/me').expect(200));
  await submit(h, client, TRIM);
  await h.services().pipeline.idle();
  assert.deepEqual(stored(h), []);
  assert.equal(h.analyzer.calls, 0);
});

test('deleted while the models are working: nothing is left stored', async (t) => {
  const { h, client } = await setup(t);
  let release;
  h.analyzer.gate = new Promise((resolve) => { release = resolve; });
  const id = await submit(h, client, TRIM);
  while (!h.analyzer.calls) await new Promise((resolve) => { setTimeout(resolve, 5); });
  await client.delete(`/api/clips/${id}`).expect(200);
  release();
  await h.services().pipeline.idle();
  assert.deepEqual(stored(h), []);
});

// A worker that stopped half way leaves what it had written. The next run of
// the job finds the clip deleted.
test('a job for a deleted clip removes what an earlier worker left', async (t) => {
  const { h, client } = await setup(t, { work: false });
  const id = await submit(h, client);
  await client.delete(`/api/clips/${id}`).expect(200);
  const left = path.join(h.root, 'left');
  fs.writeFileSync(left, 'left behind');
  const [row] = await h.rows('SELECT storage_key FROM clips WHERE id = $1', [id]);
  await h.storage.put(row.storage_key, left, 'video/mp4');
  await h.storage.put(`stills/${id}.jpg`, left, 'image/jpeg');

  h.services().pipeline.start();
  await h.services().pipeline.idle();
  assert.deepEqual(stored(h), []);
  assert.equal(h.analyzer.calls, 0);
});

test('a file that cannot be deleted then is left for the retention job', async (t) => {
  const { h, client } = await setup(t);
  const real = h.storage.delete;
  during(h.video, 'still', async () => {
    const id = (await h.rows('SELECT id FROM clips'))[0].id;
    await client.delete(`/api/clips/${id}`).expect(200);
    h.storage.delete = async () => { throw new Error('storage is down'); };
  });
  await submit(h, client);
  await h.services().pipeline.idle();
  h.storage.delete = real;
  assert.notDeepEqual(stored(h), []);
  await h.services().runRetention();
  assert.deepEqual(stored(h), []);
});
