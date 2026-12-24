// A probe or a conversion that runs out of time says nothing about the video.
// The job is tried again, and after the last try it is our error, never a
// verdict on the file. And a report says whether it found its clip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { probe } from '../src/scoring/fingerprint.ts';
import { analyzeClip, fakeModels } from '../src/scoring/index.ts';
import { createHarness, unique } from './helpers/app.ts';
import { watchHarness } from './helpers/watch.ts';

const MINUTE = 60 * 1000;
const cutShort = () => Object.assign(new Error('timed out after 60000 ms'), { interrupted: true });

test('a probe that runs out of time is not called an unreadable file', async () => {
  // One millisecond: ffprobe is killed before it has read anything.
  await assert.rejects(probe(import.meta.filename, 1), (err: any) => err.interrupted === true && err.code !== 'not_a_video');
});

async function submitted(t) {
  const h = await createHarness();
  t.after(() => h.close());
  const id = await h.upload(unique({ scoreX10: 80 }));
  const row = async () => (await h.db.query('SELECT status, message, attempts FROM clips WHERE id = $1', [id])).rows[0];
  const run = async () => {
    h.services().pipeline.kick();
    await h.services().pipeline.idle();
  };
  const later = async () => { h.advance(2 * MINUTE); await run(); };
  const send = async () => { await h.process(id, null).expect(202); await h.services().pipeline.idle(); };
  return { h, id, row, run, later, send };
}

test('a clip whose probe times out once is tried again and scored', async (t) => {
  const { h, row, later, send } = await submitted(t);
  const real = h.analyzer.probe;
  // Runs out of time once. (The real probe given no time is checked above;
  // here a fixed error keeps the test from racing ffprobe's own exit.)
  h.analyzer.probe = async () => { h.analyzer.probe = real; throw cutShort(); };
  await send();
  assert.equal((await row()).status, 'processing');
  await later();
  assert.equal((await row()).status, 'scored');
});

test('a probe that keeps timing out ends as our error, never unscorable', async (t) => {
  const { h, row, later, send, id } = await submitted(t);
  h.analyzer.probe = async () => { throw cutShort(); };
  await send();
  const seen = [await row()];
  for (let i = 0; i < 4; i++) { await later(); seen.push(await row()); }
  assert.deepEqual(seen.map((r) => r.status), ['processing', 'processing', 'error', 'error', 'error']);
  assert.equal(seen.at(-1).attempts, 3);
  assert.match(seen.at(-1).message, /our side/);
  assert.equal((await h.view(id)).status, 'error');
  assert.equal(h.analyzer.calls, 0);
});

test('a copy for the models that runs out of time is tried again, with no verdict', async (t) => {
  const { h, row, later, send } = await submitted(t);
  let tries = 0;
  h.analyzer.analyzeClip = (job) => analyzeClip(job, { ...fakeModels(0), prepare: async () => { tries += 1; throw cutShort(); } });
  await send();
  assert.equal((await row()).status, 'processing');
  await later();
  await later();
  assert.equal((await row()).status, 'error');
  assert.equal(tries, 3);
});

// ---- reports say whether they found the clip --------------------------------------

test('a report says whether the link or id matched a clip and was hidden, and nothing else about it', async (t) => {
  const h = await watchHarness(t);
  const { id, watchId } = await h.liveRow({ credit: 'a' });
  const send = async (clip: string) => (await h.report({ clip, reason: 'intimate_image' }).expect(201)).body;
  for (const [clip, matched] of [[id, true], [`https://clipchain.example/watch/${watchId}`, true],
    ['https://clipchain.example/clip/not-a-real-one', false], ['00000000-0000-4000-8000-000000000000', false]] as const) {
    const body = await send(clip);
    assert.equal(body.matched, matched, clip);
    assert.equal(body.hidClip, matched, clip);
    assert.deepEqual(Object.keys(body).sort(), ['createdAt', 'decidedAt', 'dueAt', 'hidClip', 'matched', 'reason', 'state', 'ticket']);
    assert.equal((await h.browser().get(`/api/reports/${body.ticket}`).expect(200)).body.matched, matched);
  }
});
