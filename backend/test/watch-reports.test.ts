// Reports, the admin queues, their decisions and the audit log.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { code } from './helpers/auth.ts';
import { newWallet, unique } from './helpers/app.ts';
import { watchHarness } from './helpers/watch.ts';
import { createReview } from '../src/clips/review.ts';

const HOUR = 60 * 60 * 1000;
const hoursBetween = (a, b) => (new Date(b).getTime() - new Date(a).getTime()) / HOUR;

test('a report needs no account, gets a ticket and a time it is due', async (t) => {
  const h = await watchHarness(t);
  const { watchId } = await h.liveRow({});
  const file = (reason) => h.report({ clip: watchId, reason, details: 'SECRET DETAILS', contact: 'me@example.org' });
  const other = (await file('copyright').expect(201)).body;
  assert.match(other.ticket, /^CC-[0-9A-F]{16}$/);
  assert.equal(hoursBetween(other.createdAt, other.dueAt), 7 * 24);
  assert.equal(other.state, 'open');
  assert.equal((await h.feed()).items.length, 1, 'only urgent reports hide a clip');

  const seen = (await h.api().get(`/api/reports/${other.ticket}`).expect(200)).body;
  assert.deepEqual(seen, other);
  assert.doesNotMatch(JSON.stringify(seen), /SECRET|example\.org/);
  await h.api().get('/api/reports/CC-0000000000000000').expect(404);
  await h.api().get('/api/reports/nonsense').expect(400);
  await h.report({ clip: watchId, reason: 'boring' }).expect(400);
  await h.report({ clip: watchId, details: '' }).expect(400);
  await h.report({ reason: 'other' }).expect(400);
  await h.report({ clip: watchId, contact: 'x'.repeat(201) }).expect(400);
  // A link nothing matches is still a report.
  await h.report({ clip: 'https://example.org/somewhere', reason: 'intimate_image' }).expect(201);
  assert.doesNotMatch(JSON.stringify(await h.audit()), /SECRET|example\.org/, 'no contact or details in the log');
  assert.doesNotMatch(h.logs.join(' '), /SECRET|example\.org/);
});

test('intimate image and child safety reports hide the clip at once, for 48 hours', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const links = {
    intimate_image: (c) => `http://localhost:3000/clip/${c.id}`,
    child_safety: (c) => `http://api.test/media/${c.row.video_key}`,
  };
  let handle = `h${Date.now() % 1e6}`;
  for (const [reason, link] of Object.entries(links)) {
    const shared = await h.share(owner, boss, { extra: { handle } });
    handle = undefined;
    const report = (await h.report({ clip: link(shared), reason }).expect(201)).body;
    assert.equal(hoursBetween(report.createdAt, report.dueAt), 48);
    assert.deepEqual((await h.feed()).items, []);
    await h.api().get(`/media/${shared.row.video_key}`).expect(404);
    assert.equal(fs.existsSync(h.publicFile(shared.row.video_key)), false, 'gone from the public store');
    assert.ok(h.purged.includes(`http://api.test/media/${shared.row.video_key}`));
    assert.ok(fs.existsSync(h.privateFile(shared.row.video_key)), 'kept for the person who decides');
    const { share } = (await owner.client.get(`/api/clips/${shared.id}/share`).expect(200)).body;
    assert.deepEqual([share.state, share.underReview], ['asked', true]);
    await h.services().pipeline.sweep();
    await h.idle();
    assert.equal(fs.existsSync(h.publicFile(shared.row.video_key)), false, 'no job puts it back');
    await boss.client.post(`/api/admin/reports/${report.ticket}`).send({ action: 'take_down' }).expect(200);
  }
});

test('keep brings it back, even after the original is gone; take down is for good', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const { id, row, storageKey } = await h.share(owner, boss);
  const first = (await h.report({ clip: row.public_id, reason: 'intimate_image' }).expect(201)).body;
  const second = (await h.report({ clip: row.public_id, reason: 'child_safety' }).expect(201)).body;
  await h.storage.delete(storageKey);
  await h.db.query('UPDATE clips SET storage_deleted_at = now() WHERE id = $1', [id]);

  const decide = (ticket, body) => boss.client.post(`/api/admin/reports/${ticket}`).send(body);
  await decide(first.ticket, { action: 'keep' }).expect(400); // a note is needed
  assert.equal((await decide(first.ticket, { action: 'keep', note: 'It is a comet.' }).expect(200)).body.state, 'kept');
  await h.idle();
  assert.deepEqual((await h.feed()).items, [], 'the other urgent report is still open');
  assert.equal(code(await decide(first.ticket, { action: 'close' }).expect(409)), 'already_decided');
  await decide(second.ticket, { action: 'close' }).expect(200);
  await h.idle();
  assert.equal((await h.feed()).items.length, 1);
  assert.ok(fs.existsSync(h.publicFile(row.video_key)), 'restored from the private copy');

  const third = (await h.report({ clip: id, reason: 'privacy' }).expect(201)).body;
  const also = (await h.report({ clip: id, reason: 'copyright' }).expect(201)).body;
  await decide(third.ticket, { action: 'take_down', note: 'Upheld.' }).expect(200);
  assert.equal((await h.api().get(`/api/reports/${also.ticket}`).expect(200)).body.state, 'taken_down');
  assert.deepEqual((await h.feed()).items, []);
  for (const file of [h.publicFile(row.video_key), h.privateFile(row.video_key)]) assert.equal(fs.existsSync(file), false);
  assert.equal(code(await h.ask(owner.client, id).expect(409)), 'not_shareable');
});

test('a clip a person has kept is not hidden again by the same kind of urgent report', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const { id, row } = await h.share(owner, boss);
  const report = async (reason: string) => (await h.report({ clip: row.public_id, reason }).expect(201)).body;
  const decide = async (ticket: string, action: string) => {
    await boss.client.post(`/api/admin/reports/${ticket}`).send({ action, note: 'It is a comet.' }).expect(200);
    await h.idle();
  };
  const seen = async () => [
    (await h.feed()).items.length,
    (await h.api().get(`/api/clips/${id}`)).status,
    fs.existsSync(h.publicFile(row.video_key)),
  ];
  const SHOWN = [1, 200, true];
  const HIDDEN = [0, 404, false];

  const first = await report('intimate_image');
  assert.equal(first.hidClip, true);
  assert.deepEqual(await seen(), HIDDEN);
  await decide(first.ticket, 'keep');
  assert.deepEqual(await seen(), SHOWN, 'it comes back when a person keeps it');

  const again = await report('intimate_image');
  assert.equal(again.hidClip, false);
  assert.equal(hoursBetween(again.createdAt, again.dueAt), 48, 'still a ticket with its deadline');
  await h.services().pipeline.sweep();
  await h.idle();
  assert.deepEqual(await seen(), SHOWN);
  assert.equal((await owner.client.get(`/api/clips/${id}/share`).expect(200)).body.share.state, 'live');
  await h.report({ clip: id, reason: 'other' }).expect(201);
  const queue = (await boss.client.get('/api/admin/reports').expect(200)).body.reports;
  assert.deepEqual([queue[0].ticket, queue[0].hidClip], [again.ticket, false], 'still at the top of the queue');
  assert.equal((await boss.client.get('/api/admin/queues').expect(200)).body.urgentReports, 1);

  // Another reason is something the person has not looked for.
  const other = await report('child_safety');
  assert.equal(other.hidClip, true);
  assert.deepEqual(await seen(), HIDDEN);
  // The open report that hid nothing does not keep the clip hidden either.
  await decide(other.ticket, 'keep');
  assert.deepEqual(await seen(), SHOWN);

  // A person's later decision still counts.
  await decide(again.ticket, 'take_down');
  assert.deepEqual(await seen(), HIDDEN);
});

test('a child-safety report hides the clip and its result page every time, kept before or not', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const { id, row } = await h.share(owner, boss);
  const report = async () => (await h.report({ clip: id, reason: 'child_safety' }).expect(201)).body;
  const keep = async (ticket: string) => {
    await boss.client.post(`/api/admin/reports/${ticket}`).send({ action: 'keep', note: 'It is a comet.' }).expect(200);
    await h.idle();
  };

  for (let round = 1; round <= 3; round++) {
    const sent = await report();
    assert.equal(sent.hidClip, true, `round ${round}`);
    assert.deepEqual((await h.feed()).items, []);
    await h.api().get(`/api/clips/${id}`).expect(404);
    assert.equal(fs.existsSync(h.publicFile(row.video_key)), false);
    await keep(sent.ticket);
    assert.equal((await h.feed()).items.length, 1);
    await h.api().get(`/api/clips/${id}`).expect(200);
  }
});

test('only keeping protects a clip: closing a report, or keeping it against a complaint of another kind, does not', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const { id } = await h.share(owner, boss);
  const report = async (reason: string) => (await h.report({ clip: id, reason }).expect(201)).body;
  const decide = async (ticket: string, action: string) => {
    await boss.client.post(`/api/admin/reports/${ticket}`).send({ action, note: 'Fine.' }).expect(200);
    await h.idle();
  };

  await decide((await report('copyright')).ticket, 'keep');
  const first = await report('intimate_image');
  assert.equal(first.hidClip, true);
  await decide(first.ticket, 'close');
  assert.equal((await h.feed()).items.length, 1);
  assert.equal((await report('intimate_image')).hidClip, true);
  assert.deepEqual((await h.feed()).items, []);
});

test('an urgent report hides the result page from everyone but the owner, until a person keeps or closes it', async (t) => {
  const h = await watchHarness(t);
  const [owner, other, boss] = [await h.person(), await h.person(), await h.admin()];
  // Never shared: the page is hidden all the same.
  const { id } = await h.clip(owner.userId);
  const page = () => h.api().get(`/api/clips/${id}`);
  const report = async (reason: string) => (await h.report({ clip: id, reason }).expect(201)).body.ticket;
  const decide = (ticket: string, action: string) => boss.client.post(`/api/admin/reports/${ticket}`).send({ action, note: 'Fine.' }).expect(200);
  const score = async () => (await page().expect(200)).body.score;

  const before = await score();
  await report('copyright');
  assert.equal(await score(), before, 'other reports hide nothing');

  const first = await report('intimate_image');
  const second = await report('child_safety');
  for (const client of [h.browser(), other.client, boss.client]) {
    const res = await client.get(`/api/clips/${id}`).expect(404);
    assert.equal(code(res), 'not_found');
    assert.doesNotMatch(JSON.stringify(res.body), /score|title|receipt/);
  }
  const mine = (await owner.client.get(`/api/clips/${id}`).expect(200)).body;
  assert.deepEqual([mine.score, mine.hiddenFromOthers], [before, true]);

  await decide(first, 'keep');
  await page().expect(404);
  await decide(second, 'close');
  assert.equal(await score(), before, 'the page comes back');
  assert.equal((await owner.client.get(`/api/clips/${id}`).expect(200)).body.hiddenFromOthers, undefined);
});

test('a clip taken down for any reason has its result page hidden from everyone but the owner', async (t) => {
  const h = await watchHarness(t);
  const [owner, other, boss] = [await h.person(), await h.person(), await h.admin()];
  const report = async (id: string, reason: string) => (await h.report({ clip: id, reason }).expect(201)).body.ticket;
  const takeDown = (ticket: string) => boss.client.post(`/api/admin/reports/${ticket}`).send({ action: 'take_down' }).expect(200);

  for (const reason of ['intimate_image', 'child_safety', 'copyright', 'privacy', 'violence_danger', 'other']) {
    const { id } = await h.clip(owner.userId);
    const ticket = await report(id, reason);
    // Only the urgent ones hide before a person has decided.
    await h.api().get(`/api/clips/${id}`).expect(['intimate_image', 'child_safety'].includes(reason) ? 404 : 200);
    await takeDown(ticket);
    for (const client of [h.browser(), other.client, boss.client]) {
      assert.equal(code(await client.get(`/api/clips/${id}`).expect(404)), 'not_found', reason);
    }
    const mine = (await owner.client.get(`/api/clips/${id}`).expect(200)).body;
    assert.deepEqual([mine.score, mine.hiddenFromOthers], [8, true], reason);
    // A later report that is kept or closed does not bring it back.
    const later = await report(id, 'other');
    await boss.client.post(`/api/admin/reports/${later}`).send({ action: 'close' }).expect(200);
    await h.api().get(`/api/clips/${id}`).expect(404);
  }
});

test('a report that is kept or closed without a take down leaves the page up', async (t) => {
  const h = await watchHarness(t);
  const boss = await h.admin();
  const { id } = await h.liveRow({});
  for (const [reason, action] of [['copyright', 'keep'], ['privacy', 'close']]) {
    const ticket = (await h.report({ clip: id, reason }).expect(201)).body.ticket;
    await boss.client.post(`/api/admin/reports/${ticket}`).send({ action, note: 'Fine.' }).expect(200);
    await h.api().get(`/api/clips/${id}`).expect(200);
  }
});

test('the queues: counts, urgent reports first with the time left', async (t) => {
  const h = await watchHarness(t);
  const boss = await h.admin();
  const { watchId, id } = await h.liveRow({});
  await h.report({ clip: watchId, reason: 'other' }).expect(201);
  h.advance(HOUR);
  await h.report({ clip: watchId, reason: 'child_safety' }).expect(201);
  h.advance(HOUR);
  const intimate = (await h.report({ clip: watchId, reason: 'intimate_image' }).expect(201)).body;
  await h.submit(unique({ outcome: 'needs_review' }), newWallet());
  h.advance(HOUR);

  const queues = (await boss.client.get('/api/admin/queues').expect(200)).body;
  assert.deepEqual([queues.held, queues.sharing, queues.reports, queues.urgentReports], [1, 0, 3, 2]);
  assert.ok(Math.abs(hoursBetween(h.clock(), queues.urgentDueAt) - 46) < 0.1);
  const list = (await boss.client.get('/api/admin/reports').expect(200)).body.reports;
  assert.deepEqual(list.map((r) => r.reason), ['intimate_image', 'child_safety', 'other']);
  assert.ok(Math.abs(list[0].secondsLeft - 47 * 3600) < 60);
  assert.equal(list[0].ticket, intimate.ticket);
  assert.equal(list[0].clipId, id);
  assert.equal(list[0].details, 'Please look.');
});

test('reports are limited by address', async (t) => {
  const h = await watchHarness(t, { rateLimits: true });
  let last;
  for (let i = 0; i < 11; i++) last = await h.report({ clip: 'somewhere' });
  assert.equal(last.status, 429);
});

test('every admin route refuses everyone but an admin, and no route makes one', async (t) => {
  const h = await watchHarness(t);
  const user = await h.person('plain');
  const temporary = h.browser();
  await h.uploadWith(temporary);
  const id = '11111111-1111-1111-1111-111111111111';
  const routes = [
    ['get', '/api/admin/queues'], ['get', '/api/admin/held'], ['post', `/api/admin/held/${id}/preview`], ['post', `/api/admin/held/${id}`],
    ['get', '/api/admin/sharing'], ['post', `/api/admin/sharing/${id}`], ['get', '/api/admin/reports'],
    ['post', '/api/admin/reports/CC-0000000000000000'], ['get', `/api/admin/clips/${id}/video`], ['get', `/api/admin/clips/${id}/file`],
    ['get', '/API/Admin/Queues'], ['get', '/api/admin/queues/'], ['get', '/api/admin/anything'],
  ];
  for (const [method, url] of routes) {
    for (const [client, status, expected] of [[h.browser(), 401, 'not_signed_in'], [temporary, 403, 'admin_only'], [user.client, 403, 'admin_only']] as const) {
      const res = await client[method](url).send(method === 'post' ? { decision: 'approve' } : undefined);
      assert.equal(res.status, status, `${method} ${url}`);
      assert.equal(code(res), expected);
    }
  }
  await user.client.patch('/api/me').send({ handle: 'boss', role: 'admin' }).expect(200);
  await user.client.post('/api/auth/update-user').send({ role: 'admin' }).expect(404);
  assert.deepEqual((await h.db.query(`SELECT * FROM users WHERE role = 'admin'`)).rows, []);
});

test('held clips: the API and the command line follow the same rules', async (t) => {
  const h = await watchHarness(t);
  const boss = await h.admin();
  const held = () => h.submit(unique({ outcome: 'needs_review' }), newWallet());
  const [one, two, three] = [await held(), await held(), await held()];
  const cli = createReview({ db: h.db, storage: h.storage, config: h.config, matcher: { similarity: h.analyzer.similarity, threshold: 0.9 }, clock: h.clock });
  const decide = (id, body) => boss.client.post(`/api/admin/held/${id}`).send(body);

  assert.deepEqual((await boss.client.get('/api/admin/held').expect(200)).body.clips.map((c) => c.clipId), [one.id, two.id, three.id]);
  for (const score of ['10.5', '7.25', 'x', '']) {
    const api = (await decide(one.id, { decision: 'approve', score }).expect(400)).body.error.message;
    await assert.rejects(cli.approve(one.id, score), { message: api });
  }
  await decide(one.id, { decision: 'maybe' }).expect(400);
  await decide(one.id, { decision: 'reject', reason: '  ' }).expect(400);

  const { message } = (await boss.client.post(`/api/admin/held/${one.id}/preview`).send({ reason: 'Staged.' }).expect(200)).body;
  const rejected = (await decide(one.id, { decision: 'reject', reason: 'Staged.' }).expect(200)).body;
  assert.equal(rejected.message, message);
  assert.equal((await cli.reject(two.id, 'Staged.')).message, message);
  assert.equal((await h.getClip(one.id)).message, message, 'what the person sees');

  const approved = (await decide(three.id, { decision: 'approve', score: 8 }).expect(200)).body;
  assert.deepEqual([approved.status, approved.score], ['scored', 8]);
  assert.equal(code(await decide(three.id, { decision: 'approve', score: 8 }).expect(409)), 'not_in_review');
  await assert.rejects(cli.approve(three.id, '8.0'), { code: 'not_in_review' });
  const log = (await h.audit()).filter((e) => e.action.startsWith('held_'));
  assert.deepEqual(log.map((e) => [e.actor, e.action, e.target]), [
    [boss.userId, 'held_rejected', one.id], ['cli', 'held_rejected', two.id], [boss.userId, 'held_approved', three.id],
  ]);
});

test('every admin view and decision is in the audit log, which cannot be changed', async (t) => {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const { id } = await h.clip(owner.userId);
  await h.ask(owner.client, id).expect(202);
  await boss.client.get('/api/admin/queues').expect(200);
  await boss.client.get('/api/admin/held').expect(200);
  await boss.client.get('/api/admin/sharing').expect(200);
  await boss.client.get('/api/admin/reports').expect(200);

  const link = (await boss.client.get(`/api/admin/clips/${id}/video`).expect(200)).body;
  assert.equal(link.source, 'original');
  assert.equal(link.expiresInSeconds, 300);
  const video = await boss.client.get(link.url).expect(200);
  assert.equal(video.headers['content-type'], 'video/mp4');
  assert.equal(video.headers['cache-control'], 'private, no-store');
  await boss.client.get(link.url.replace(/signature=\w{8}/, 'signature=00000000')).expect(403);
  await boss.client.get(link.url.replace(/expires=\d+/, 'expires=9999999999999')).expect(403);
  await boss.client.get(`/api/admin/clips/${id}/file`).expect(403);
  // A link is for the admin it was made for, and for five minutes.
  const colleague = await h.admin();
  await colleague.client.get(link.url).expect(403);
  h.advance(6 * 60 * 1000);
  await boss.client.get(link.url).expect(403);

  await h.approve(boss, id).expect(200);
  await h.idle();
  const report = (await h.report({ clip: id }).expect(201)).body;
  await boss.client.post(`/api/admin/reports/${report.ticket}`).send({ action: 'take_down' }).expect(200);

  // A private clip that nothing is waiting on is none of an admin's business.
  const private_ = await h.clip(owner.userId);
  assert.equal(code(await boss.client.get(`/api/admin/clips/${private_.id}/video`).expect(403)), 'not_in_a_queue');

  const mine = (await h.audit()).filter((e) => e.actor === boss.userId).map((e) => [e.action, e.target]);
  assert.deepEqual(mine, [
    ['view_held', 'held'], ['view_sharing', 'sharing'], ['view_reports', 'reports'],
    ['view_video', id], ['share_approved', id], ['report_take_down', report.ticket], ['share_taken_down', id],
  ]);
  for (const sql of [`UPDATE audit_log SET actor = 'x'`, 'DELETE FROM audit_log', 'TRUNCATE audit_log']) {
    await assert.rejects(h.db.query(sql), /add only/);
  }
});
