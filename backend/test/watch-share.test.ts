// Sharing: request, approval, the shared copy, taking down, and who may do what.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { code } from './helpers/auth.ts';
import { unique } from './helpers/app.ts';
import { CONFIRMATIONS, probeJson, uprightClip, watchHarness } from './helpers/watch.ts';
import { createPipeline } from '../src/clips/pipeline.ts';
import { createWatchFiles } from '../src/watch/files.ts';
import { SHARE_HOLD_DAYS } from '../../shared/watch.ts';

const DAY = 24 * 60 * 60 * 1000;

test('request to live to taken down: a clean copy, then nothing left', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const { id, storageKey } = await h.clip(owner.userId, { scoreX10: 80 });

  const before = (await owner.client.get(`/api/clips/${id}/share`).expect(200)).body;
  assert.deepEqual(before, { share: null, handle: null });
  const asked = (await h.ask(owner.client, id, { handle: 'sky_watcher', place: 'Lisbon' }).expect(202)).body;
  assert.equal(asked.share.state, 'asked');
  assert.equal(asked.share.approved, false);
  assert.equal(asked.handle, 'sky_watcher');
  assert.equal(code(await h.ask(owner.client, id).expect(409)), 'already_shared');
  assert.deepEqual((await h.feed()).items, [], 'nothing is public before a person approves it');

  const queue = (await boss.client.get('/api/admin/sharing').expect(200)).body.requests;
  assert.deepEqual(queue.map((r) => [r.clipId, r.handle, r.score, r.videoAvailable]), [[id, 'sky_watcher', 8, true]]);
  assert.equal((await h.approve(boss, id).expect(200)).body.approved, true);
  assert.equal(code(await h.approve(boss, id).expect(409)), 'already_decided');
  await h.idle();

  const { rows: [row] } = await h.db.query('SELECT * FROM shares WHERE clip_id = $1', [id]);
  assert.equal(row.state, 'live', row.copy_error);
  const video = h.publicFile(row.video_key);
  assert.ok(fs.existsSync(video) && fs.existsSync(h.publicFile(row.poster_key)));

  // 720p H.264, starts quickly, and says nothing about where or on what.
  const info = probeJson(video);
  const picture = info.streams.find((s) => s.codec_type === 'video');
  assert.equal(picture.codec_name, 'h264');
  assert.deepEqual([picture.width, picture.height], [1280, 720]);
  assert.deepEqual(info.streams.map((s) => s.codec_type).sort(), ['audio', 'video']);
  const said = JSON.stringify([info.format.tags, info.streams.map((s) => [s.tags, s.side_data_list]), info.chapters]);
  assert.doesNotMatch(said, /37\.77|122\.41|location|Apple|iPhone|MySecretPhone|creation_time/i);
  const bytes = fs.readFileSync(video);
  assert.equal(bytes.indexOf('+37.7749'), -1);
  assert.ok(bytes.indexOf('moov') < bytes.indexOf('mdat'), 'faststart');
  assert.match(JSON.stringify(probeJson(h.privateFile(storageKey)).format.tags), /37\.7749/, 'the original had it');

  const item = (await h.feed()).items[0];
  assert.equal(item.title, 'A bright fireball');
  assert.equal(item.handle, 'sky_watcher');
  assert.equal(item.place, 'Lisbon');
  assert.equal(item.flashes, false);
  assert.equal(item.videoUrl, `http://api.test/media/${row.video_key}`);
  assert.notEqual(item.watchId, id);

  const served = await h.api().get(`/media/${row.video_key}`).set('Range', 'bytes=0-99').expect(206);
  assert.equal(served.headers['content-type'], 'video/mp4');
  assert.equal(served.headers['cross-origin-resource-policy'], 'cross-origin');
  await h.api().get(`/media/${row.poster_key}`).expect(200);

  const down = (await owner.client.delete(`/api/clips/${id}/share`).expect(200)).body;
  assert.equal(down.share.state, 'taken_down');
  for (const file of [video, h.publicFile(row.poster_key), h.privateFile(row.video_key), h.privateFile(row.poster_key)]) {
    assert.equal(fs.existsSync(file), false, file);
  }
  assert.ok(h.purged.includes(item.videoUrl) && h.purged.includes(item.posterUrl));
  await h.api().get(`/media/${row.video_key}`).expect(404);
  assert.deepEqual((await h.feed()).items, []);
  assert.ok(fs.existsSync(h.privateFile(storageKey)), 'the private original is the owner’s, and stays');

  // Asked again, it starts over under new names.
  await h.ask(owner.client, id).expect(202);
  await h.approve(boss, id).expect(200);
  await h.idle();
  const { rows: [again] } = await h.db.query('SELECT * FROM shares WHERE clip_id = $1', [id]);
  assert.equal(again.state, 'live');
  assert.notEqual(again.video_key, row.video_key);
});

test('a clip filmed upright stays upright, at 720 wide', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  assert.match(JSON.stringify(probeJson(uprightClip()).streams[0].side_data_list), /rotation/);
  const { row } = await h.share(owner, boss, { file: uprightClip() });
  const picture = probeJson(h.publicFile(row.video_key)).streams.find((s) => s.codec_type === 'video');
  assert.deepEqual([picture.width, picture.height, picture.side_data_list], [720, 1280, undefined]);
});

test('/media serves only live copies, and no path leads out of it', async (t) => {
  const h = await watchHarness(t);
  const { rows: [{ video_key }] } = await h.liveRow({}).then(({ id }) => h.db.query('SELECT video_key FROM shares WHERE clip_id = $1', [id]));
  fs.mkdirSync(h.publicFile('watch'), { recursive: true });
  fs.writeFileSync(h.publicFile(video_key), 'public');
  fs.writeFileSync(h.publicFile('watch/11111111-1111-1111-1111-111111111111.mp4'), 'not in the database');
  await h.api().get(`/media/${video_key}`).expect(200);
  await h.api().get('/media/watch/11111111-1111-1111-1111-111111111111.mp4').expect(404);
  for (const bad of [
    '/media/watch/..%2f..%2fobjects%2fx.mp4', '/media/watch/%2e%2e%2f%2e%2e%2fetc%2fpasswd', '/media/watch/../../objects',
    `/media/watch/${video_key.slice(6)}%00.jpg`, '/media/clips/x.mp4', '/media/', '/media/watch/',
  ]) {
    const res = await h.api().get(bad);
    assert.ok(res.status === 404 || res.status === 400, `${bad} answered ${res.status}`);
  }
  h.config.watch.watchOpen = false;
  await h.api().get(`/media/${video_key}`).expect(404);
});

test('a refusal gives its reason, and the owner may ask again', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person('owner1'), await h.admin()];
  const { id } = await h.clip(owner.userId);
  await h.ask(owner.client, id).expect(202);
  await boss.client.post(`/api/admin/sharing/${id}`).send({ decision: 'refuse' }).expect(400);
  const refused = (await boss.client.post(`/api/admin/sharing/${id}`)
    .send({ decision: 'refuse', reason: 'A neighbour can be recognised.' }).expect(200)).body;
  assert.equal(refused.state, 'refused');
  const { share } = (await owner.client.get(`/api/clips/${id}/share`).expect(200)).body;
  assert.equal(share.reason, 'A neighbour can be recognised.');
  assert.equal(code(await h.approve(boss, id).expect(409)), 'already_decided');
  assert.equal((await h.ask(owner.client, id).expect(202)).body.share.reason, null);
  const mine = (await owner.client.get('/api/shares').expect(200)).body.shares;
  assert.deepEqual(mine.map((s) => [s.clipId, s.state]), [[id, 'asked']]);
});

test('only the owner, signed in for real, can share or take down', async (t) => {
  const h = await watchHarness(t);
  const [owner, other, boss] = [await h.person(), await h.person(), await h.admin()];
  const { id, row, storageKey } = await h.share(owner, boss);

  assert.equal(code(await h.ask(other.client, id).expect(404)), 'not_found');
  await other.client.get(`/api/clips/${id}/share`).expect(404);
  await other.client.delete(`/api/clips/${id}/share`).expect(404);
  await h.browser().delete(`/api/clips/${id}/share`).expect(401);
  assert.equal(code(await h.ask(h.browser(), id).expect(401)), 'not_signed_in');
  // Nor watch the private video: only an admin, and only through a logged link.
  assert.equal(code(await other.client.get(`/api/admin/clips/${id}/video`).expect(403)), 'admin_only');
  await other.client.get(`/api/admin/clips/${id}/file`).expect(403);
  await h.api().get(`/media/${storageKey}`).expect(404);
  assert.equal((await h.db.query('SELECT state FROM shares')).rows[0].state, 'live');

  const temporary = h.browser();
  const clipId = await h.uploadWith(temporary);
  await h.db.query(`UPDATE clips SET status = 'scored', score_x10 = 70 WHERE id = $1`, [clipId]);
  assert.equal(code(await h.ask(temporary, clipId).expect(403)), 'sign_in_required');
  assert.ok(row);
});

test('what cannot be shared, the handle rules and the five a day', async (t) => {
  const h = await watchHarness(t);
  const owner = await h.person();
  const first = await h.clip(owner.userId);
  const send = (id, body) => owner.client.post(`/api/clips/${id}/share`).send(body);
  const good = { title: 'T', confirmations: CONFIRMATIONS };

  for (const missing of Object.keys(CONFIRMATIONS)) {
    const res = await send(first.id, { ...good, confirmations: { ...CONFIRMATIONS, [missing]: false } }).expect(400);
    assert.equal(code(res), 'confirm_required');
  }
  await send(first.id, { confirmations: CONFIRMATIONS }).expect(400);
  assert.equal(code(await send(first.id, good).expect(400)), 'handle_required');
  assert.equal(code(await send(first.id, { ...good, handle: 'No Spaces' }).expect(400)), 'handle_invalid');
  await h.person('taken_name');
  assert.equal(code(await send(first.id, { ...good, handle: 'taken_name' }).expect(409)), 'handle_taken');
  assert.equal((await h.db.query('SELECT * FROM shares')).rows.length, 0);
  await send(first.id, { ...good, handle: 'mine' }).expect(202);

  const refuse = async (column, value, expected) => {
    const { id } = await h.clip(owner.userId);
    await h.db.query(`UPDATE clips SET ${column} = $2 WHERE id = $1`, [id, value]);
    assert.equal(code(await send(id, good).expect(409)), expected, column);
  };
  await refuse('status', 'needs_review', 'not_shareable');
  await refuse('demo', true, 'not_shareable');
  await refuse('watch_blocked_at', new Date(), 'not_shareable');
  await refuse('watch_hidden_at', new Date(), 'under_review');
  await refuse('storage_deleted_at', new Date(), 'video_gone');
  // A file scoring was tested on (the first row of eval/manifest.csv).
  await refuse('sha256', '2e15b7d8cd841e7ab8a63668481c33e09fa22804f752003910ac0b2592063397', 'not_shareable');

  for (let i = 0; i < 4; i++) await send((await h.clip(owner.userId)).id, good).expect(202);
  const sixth = await h.clip(owner.userId);
  assert.equal(code(await send(sixth.id, good).expect(429)), 'daily_limit_reached');
  h.advance(25 * 60 * 60 * 1000);
  await send(sixth.id, good).expect(202);
});

test('switches closed: no asking, no feed, no guessing; taking down and reporting still work', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const { id, row } = await h.share(owner, boss);
  assert.deepEqual([(await h.api().get('/api/config').expect(200)).body].map((c) => [c.sharingOpen, c.watchOpen]), [[true, true]]);

  h.config.watch.sharingOpen = false;
  h.config.watch.watchOpen = false;
  const config = (await h.api().get('/api/config').expect(200)).body;
  assert.deepEqual([config.sharingOpen, config.watchOpen], [false, false]);
  assert.equal(code(await h.api().get('/api/feed').expect(403)), 'watch_closed');
  assert.equal(code(await h.browser().post(`/api/clips/${row.public_id}/call`).send({ level: 'rare' }).expect(403)), 'watch_closed');
  const next = await h.clip(owner.userId);
  assert.equal(code(await h.ask(owner.client, next.id).expect(403)), 'sharing_closed');
  await h.report({ clip: id }).expect(201);
  await owner.client.delete(`/api/clips/${id}/share`).expect(200);
});

// Retention, with the clip's usual deletion time `days` ago.
async function retainAt(h, id: string, days: number) {
  await h.db.query('UPDATE clips SET delete_after = $2 WHERE id = $1', [id, new Date(h.clock().getTime() - days * DAY)]);
  await h.services().runRetention();
}

test('a request waiting to be checked keeps the original, and can still be approved', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const { id, storageKey } = await h.clip(owner.userId);
  const unasked = await h.clip(owner.userId);
  await h.ask(owner.client, id).expect(202);

  await retainAt(h, unasked.id, 0.01);
  assert.equal(await h.storage.head(unasked.storageKey), null, 'without a request it goes on time');
  await retainAt(h, id, SHARE_HOLD_DAYS - 0.01);
  assert.ok(await h.storage.head(storageKey), 'held while the request waits');

  const [request] = (await boss.client.get('/api/admin/sharing').expect(200)).body.requests;
  const { rows: [{ delete_after }] } = await h.db.query('SELECT delete_after FROM clips WHERE id = $1', [id]);
  assert.equal(new Date(request.videoDeletedAfter).getTime() - delete_after.getTime(), SHARE_HOLD_DAYS * DAY);
  assert.equal(request.videoAvailable, true);

  // Approved, but the copy is not made yet: still held, and not closed.
  await h.services().pipeline.stop(0);
  await h.approve(boss, id).expect(200);
  await h.services().runRetention();
  assert.ok(await h.storage.head(storageKey));
  h.restart();
  h.services().pipeline.kick();
  await h.idle();
  const { rows: [share] } = await h.db.query('SELECT state FROM shares WHERE clip_id = $1', [id]);
  assert.equal(share.state, 'live');

  // Once live it has its own copy, and the original goes.
  await h.services().runRetention();
  assert.equal(await h.storage.head(storageKey), null);
  assert.equal((await h.feed()).items.length, 1);
});

test('still undecided after the extra days: the original is deleted and the request closed, with the reason', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const { id, storageKey } = await h.clip(owner.userId);
  await h.ask(owner.client, id).expect(202);
  await retainAt(h, id, SHARE_HOLD_DAYS + 0.01);

  assert.equal(await h.storage.head(storageKey), null);
  const { share } = (await owner.client.get(`/api/clips/${id}/share`).expect(200)).body;
  assert.deepEqual([share.state, share.timedOut], ['refused', true]);
  assert.match(share.reason, /Nobody decided on this request in time/);
  assert.deepEqual((await boss.client.get('/api/admin/sharing').expect(200)).body.requests, []);
  assert.equal(code(await h.approve(boss, id).expect(409)), 'already_decided');
  assert.deepEqual((await h.audit()).filter((e) => e.action === 'share_timed_out'), [
    { actor: 'system', action: 'share_timed_out', target: id, detail: null },
  ]);
  await h.services().runRetention();
  assert.equal((await h.audit()).filter((e) => e.action === 'share_timed_out').length, 1);
});

test('a request withdrawn or refused holds the original no longer', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const [one, two] = [await h.clip(owner.userId), await h.clip(owner.userId)];
  await h.ask(owner.client, one.id).expect(202);
  await h.ask(owner.client, two.id, { handle: undefined }).expect(202);
  await owner.client.delete(`/api/clips/${one.id}/share`).expect(200);
  await boss.client.post(`/api/admin/sharing/${two.id}`).send({ decision: 'refuse', reason: 'Too dark.' }).expect(200);
  for (const clip of [one, two]) {
    await retainAt(h, clip.id, 1);
    assert.equal(await h.storage.head(clip.storageKey), null);
  }
  const { share } = (await owner.client.get(`/api/clips/${two.id}/share`).expect(200)).body;
  assert.deepEqual([share.reason, share.timedOut], ['Too dark.', false]);
});

test('deleting a clip or the account takes the shared copy with it', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const one = await h.share(owner, boss);
  const two = await h.share(owner, boss, { extra: { handle: undefined } });

  await owner.client.delete(`/api/clips/${one.id}`).expect(200);
  assert.equal(fs.existsSync(h.publicFile(one.row.video_key)), false);
  assert.equal(fs.existsSync(h.privateFile(one.row.video_key)), false);
  assert.ok(fs.existsSync(h.publicFile(two.row.video_key)));
  const { rows: [gone] } = await h.db.query('SELECT state, title, place FROM shares WHERE clip_id = $1', [one.id]);
  assert.deepEqual(gone, { state: 'taken_down', title: null, place: null });

  await owner.client.delete('/api/me').expect(200);
  assert.equal(fs.existsSync(h.publicFile(two.row.video_key)), false);
  assert.deepEqual((await h.feed()).items, []);
});

test('the sweep finishes what an erase or a failed delete left behind', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const { id, row } = await h.share(owner, boss);
  // Deleted by a path that knows nothing of shares.
  await h.db.query('UPDATE clips SET deleted_at = now() WHERE id = $1', [id]);
  assert.deepEqual((await h.feed()).items, [], 'out of the feed at once');
  await h.services().pipeline.sweep();
  assert.equal(fs.existsSync(h.publicFile(row.video_key)), false);
  assert.equal((await h.db.query('SELECT video_key FROM shares')).rows[0].video_key, null);
});

test('a worker that dies mid-copy: another finishes it, once', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const { id } = await h.clip(owner.userId);
  await h.ask(owner.client, id).expect(202);
  await h.services().pipeline.stop(0); // the API's own worker stays out of it

  let reached: () => void;
  let release: () => void;
  const stuck = new Promise<void>((resolve) => { reached = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const files = createWatchFiles({ db: h.db, storage: h.storage, config: h.config, logger: { error() {} } });
  const puts: string[] = [];
  const worker = (put) => createPipeline({
    db: h.db, storage: h.storage, analyzer: h.analyzer, config: h.config, clock: h.clock, logger: { error() {} },
    pollMs: 0, watchFiles: { ...files, publicStore: { ...files.publicStore, put } },
  });
  await h.approve(boss, id).expect(200);
  const dying = worker(async () => { reached(); await gate; });
  await stuck;
  await dying.stop(0); // no more heartbeats: its lease runs out

  const next = worker(async (key, file, type) => { puts.push(key); await files.publicStore.put(key, file, type); });
  t.after(() => next.stop());
  h.advance(91_000);
  await next.idle();
  const share = async () => (await h.db.query('SELECT * FROM shares')).rows[0];
  const live = await share();
  assert.equal(live.state, 'live');
  assert.equal(puts.length, 2, 'one video and one poster');

  // The first one wakes up late: it must not undo what the second did.
  release();
  await new Promise((resolve) => { setTimeout(resolve, 200); });
  assert.deepEqual(await share(), live);
  assert.ok(fs.existsSync(h.publicFile(live.video_key)));
  const { rows: jobs } = await h.db.query(`SELECT state, attempts FROM jobs WHERE kind = 'copy'`);
  assert.deepEqual(jobs, [{ state: 'done', attempts: 2 }]);
});

test('taken down while the copy is being made: nothing is left public', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const { id } = await h.clip(owner.userId);
  await h.ask(owner.client, id).expect(202);
  await h.services().pipeline.stop(0);
  const files = createWatchFiles({ db: h.db, storage: h.storage, config: h.config, logger: { error() {} } });
  const keys: string[] = [];
  await h.approve(boss, id).expect(200);
  const worker = createPipeline({
    db: h.db, storage: h.storage, analyzer: h.analyzer, config: h.config, clock: h.clock, logger: { error() {} }, pollMs: 0,
    watchFiles: {
      ...files,
      publicStore: {
        ...files.publicStore,
        put: async (key, file, type) => {
          if (!keys.length) await owner.client.delete(`/api/clips/${id}/share`).expect(200);
          keys.push(key);
          await files.publicStore.put(key, file, type);
        },
      },
    },
  });
  t.after(() => worker.stop());
  await worker.idle();
  assert.equal(keys.length, 2);
  for (const key of keys) {
    assert.equal(fs.existsSync(h.publicFile(key)), false);
    assert.equal(fs.existsSync(h.privateFile(key)), false);
  }
  assert.equal((await h.db.query('SELECT state FROM shares')).rows[0].state, 'taken_down');
});

test('a copy that cannot be made goes back to the queue with the reason', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const { id, storageKey } = await h.clip(owner.userId);
  await h.ask(owner.client, id).expect(202);
  await h.storage.put(storageKey, import.meta.filename, 'video/mp4'); // not a video
  await h.approve(boss, id).expect(200);
  for (let i = 0; i < 4; i++) {
    await h.idle();
    h.advance(61_000);
    h.services().pipeline.kick();
  }
  await h.idle();
  const [request] = (await boss.client.get('/api/admin/sharing').expect(200)).body.requests;
  assert.match(request.copyError, /could not be made after 3 tries/);
  assert.deepEqual((await h.db.query(`SELECT state, attempts FROM jobs WHERE kind = 'copy'`)).rows, [{ state: 'done', attempts: 4 }]);
  assert.deepEqual((await h.feed()).items, []);
  assert.ok(unique);
});
