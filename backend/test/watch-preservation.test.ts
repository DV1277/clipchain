// Child-safety reports (what cannot be deleted, what is kept apart and for how
// long), copyright notices, and how long reports keep what people wrote.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { code } from './helpers/auth.ts';
import { CLAIM, watchHarness } from './helpers/watch.ts';

const DAY = 24 * 60 * 60 * 1000;
const NUMBER = 'CT-1234567';

async function setup(t) {
  const h = await watchHarness(t);
  const [owner, boss] = [await h.person(), await h.admin()];
  const file = async (clip: string, reason = 'child_safety', extra: object = {}) =>
    (await h.report({ clip, reason, ...extra }).expect(201)).body.ticket as string;
  const decide = (ticket: string, action: string, extra: object = {}) =>
    boss.client.post(`/api/admin/reports/${ticket}`).send({ action, note: 'Checked.', ...extra });
  const sendOn = (ticket: string) => decide(ticket, 'report_ncmec', { cybertipReport: NUMBER });
  // Long past the clip's usual 30 days.
  const retain = async (id: string) => {
    await h.db.query('UPDATE clips SET delete_after = $2 WHERE id = $1', [id, new Date(h.clock().getTime() - 60 * DAY)]);
    await h.services().runRetention();
  };
  const row = async (table: string, column: string, value: string) =>
    (await h.db.query(`SELECT * FROM ${table} WHERE ${column} = $1`, [value])).rows[0];
  const exists = async (key: string) => Boolean(await h.storage.head(key));
  return { h, owner, boss, file, decide, sendOn, retain, row, exists };
}

test('an open child-safety report: nothing can be deleted, and the refusal gives nothing away', async (t) => {
  const { h, owner, boss, file, decide, retain, row, exists } = await setup(t);
  const { id, storageKey, row: share } = await h.share(owner, boss);
  const other = await h.clip(owner.userId);
  const ticket = await file(id);
  assert.ok(await exists(`preserved/${storageKey}`), 'copied at once, out of reach of anything that deletes clips/');

  for (const url of [`/api/clips/${id}`, '/api/me']) {
    const res = await owner.client.delete(url).expect(409);
    assert.equal(code(res), 'delete_unavailable');
    assert.match(res.body.error.message, /can’t be deleted right now/);
    assert.doesNotMatch(res.body.error.message, /report|safety|child|review|law/i);
  }
  // Refused before anything was touched.
  const kept = await row('shares', 'clip_id', id);
  assert.deepEqual([kept.title, kept.video_key], ['A bright fireball', share.video_key]);
  assert.equal((await row('clips', 'id', id)).deleted_at, null);
  const stranger = await h.person();
  assert.equal(code(await stranger.client.delete(`/api/clips/${id}`).expect(404)), 'not_found');

  // Taking the share down still works, and keeps the private copy.
  await owner.client.delete(`/api/clips/${id}/share`).expect(200);
  await h.services().pipeline.sweep();
  assert.equal(fs.existsSync(h.publicFile(share.video_key)), false);
  assert.ok(await exists(share.video_key));

  await h.db.query(`UPDATE clips SET ip_hash = 'x', created_at = $2 WHERE id = $1`, [id, new Date(h.clock().getTime() - 5 * DAY)]);
  await retain(id);
  assert.ok(await exists(storageKey), 'retention leaves it');
  assert.equal((await row('clips', 'id', id)).ip_hash, 'x', 'and its row');
  // A clip of the same owner with no report can still be deleted.
  await owner.client.delete(`/api/clips/${other.id}`).expect(200);

  // Closed without going to the authorities, everything is as before.
  await decide(ticket, 'close').expect(200);
  await h.services().runRetention();
  assert.equal(await exists(storageKey), false);
  assert.equal(await exists(`preserved/${storageKey}`), false, 'the copy goes with the hold');
  assert.equal(await row('preservations', 'clip_id', id), undefined);
  await owner.client.delete(`/api/clips/${id}`).expect(200);
  await owner.client.delete('/api/me').expect(200);
});

test('other urgent reports do not block deleting', async (t) => {
  const { h, owner, file } = await setup(t);
  const { id } = await h.clip(owner.userId);
  await file(id, 'intimate_image');
  await owner.client.delete(`/api/clips/${id}`).expect(200);
});

test('reported to NCMEC: the files and record are kept apart for a year, whatever happens to the account', async (t) => {
  const { h, owner, boss, file, decide, sendOn, retain, row, exists } = await setup(t);
  const { id, storageKey, row: share } = await h.share(owner, boss);
  await h.storage.put(`stills/${id}.jpg`, import.meta.filename, 'image/jpeg');
  await h.db.query('UPDATE clips SET still_key = $2 WHERE id = $1', [id, `stills/${id}.jpg`]);
  const ticket = await file(id);
  const copyright = await file(id, 'copyright');
  const files = [storageKey, `stills/${id}.jpg`, share.video_key, share.poster_key];

  assert.equal(code(await sendOn(copyright).expect(409)), 'not_child_safety');
  await decide(ticket, 'report_ncmec').expect(400);
  assert.equal((await row('reports', 'ticket', ticket)).state, 'open');
  const public_ = (await sendOn(ticket).expect(200)).body;
  assert.equal(public_.state, 'taken_down', 'the public ticket does not say where it went');
  assert.equal((await h.api().get(`/api/reports/${ticket}`).expect(200)).body.state, 'taken_down');

  const saved = await row('reports', 'ticket', ticket);
  assert.deepEqual([saved.state, saved.cybertip_report], ['reported', NUMBER]);
  const year = new Date(saved.decided_at);
  year.setUTCFullYear(year.getUTCFullYear() + 1);
  assert.equal(saved.preserve_until.getTime(), year.getTime());
  assert.equal((await row('reports', 'ticket', copyright)).state, 'taken_down');
  for (const key of files) {
    assert.equal(await exists(key), false, `${key} is moved`);
    assert.ok(await exists(`preserved/${key}`), `preserved/${key}`);
  }
  assert.equal(fs.existsSync(h.publicFile(share.video_key)), false);
  const { record } = await row('preservations', 'clip_id', id);
  assert.equal(record.clip.title, (await row('clips', 'id', id)).title);
  assert.equal(record.account.id, owner.userId);
  assert.equal(record.account.wallets.length, 1);
  assert.ok((await h.audit()).some((e) => e.actor === boss.userId && e.action === 'report_ncmec'
    && e.target === ticket && e.detail === `CyberTipline report ${NUMBER}`));

  // Gone for everyone else; the owner gets no picture and no bounty.
  await h.api().get(`/api/clips/${id}`).expect(404);
  assert.equal((await owner.client.get(`/api/clips/${id}`).expect(200)).body.stillUrl, null);
  await owner.client.get(`/api/clips/${id}/still`).expect(404);
  // Nor an admin, through the website.
  assert.equal(code(await boss.client.get(`/api/admin/clips/${id}/video`).expect(403)), 'not_in_a_queue');

  // Deleting the clip and the account is allowed, and leaves what is kept.
  await owner.client.delete(`/api/clips/${id}`).expect(200);
  await owner.client.delete('/api/me').expect(200);
  await retain(id);
  year.setUTCDate(year.getUTCDate() - 1);
  h.advance(year.getTime() - h.clock().getTime());
  await h.services().runRetention();
  for (const key of files) assert.ok(await exists(`preserved/${key}`), `still kept: ${key}`);
  assert.equal((await row('preservations', 'clip_id', id)).record.account.id, owner.userId);
  assert.equal((await row('reports', 'ticket', ticket)).details, 'Please look.', 'not deleted while preserved');

  h.advance(2 * DAY);
  await h.services().runRetention();
  for (const key of files) assert.equal(await exists(`preserved/${key}`), false, `gone: ${key}`);
  assert.equal(await row('preservations', 'clip_id', id), undefined);
  const after = await row('reports', 'ticket', ticket);
  assert.deepEqual([after.details, after.cybertip_report, after.state, after.reason], [null, null, 'reported', 'child_safety']);
  assert.ok((await h.audit()).some((e) => e.action === 'preserved_files_deleted' && e.target === id));
});

test('a copy that fails leaves the report open; a move that fails is finished by retention', async (t) => {
  const { h, owner, file, sendOn, retain, row, exists } = await setup(t);
  const { id, storageKey } = await h.clip(owner.userId);
  const { copy, delete: remove } = h.storage;
  h.storage.copy = async () => { throw new Error('no room'); };
  const ticket = await file(id);
  await sendOn(ticket).expect(500);
  assert.equal((await row('reports', 'ticket', ticket)).state, 'open', 'nothing recorded without the copy');
  await retain(id);
  assert.ok(await exists(storageKey), 'still held');

  h.storage.copy = copy;
  h.storage.delete = async () => { throw new Error('busy'); };
  await sendOn(ticket).expect(200);
  assert.ok(await exists(storageKey) && await exists(`preserved/${storageKey}`));
  h.storage.delete = remove;
  await h.services().runRetention();
  assert.equal(await exists(storageKey), false);
  assert.ok(await exists(`preserved/${storageKey}`));
});

test('a take down on another kind of report leaves the child-safety one open, and the files held', async (t) => {
  const { h, owner, file, decide, retain, row, exists } = await setup(t);
  const { id, storageKey } = await h.clip(owner.userId);
  const [child, copyright] = [await file(id), await file(id, 'copyright')];
  await decide(copyright, 'take_down').expect(200);
  assert.equal((await row('reports', 'ticket', child)).state, 'open');
  await retain(id);
  assert.ok(await exists(storageKey));
});

test('an admin opening the video of a child-safety report is in the audit log', async (t) => {
  const { h, owner, boss, file } = await setup(t);
  const { id } = await h.clip(owner.userId);
  await file(id);
  await boss.client.get('/api/admin/reports').expect(200);
  await boss.client.get(`/api/admin/clips/${id}/video`).expect(200);
  await owner.client.get(`/api/admin/clips/${id}/video`).expect(403);
  assert.deepEqual((await h.audit()).filter((e) => e.action.startsWith('view_')).map((e) => [e.actor, e.action, e.target]), [
    [boss.userId, 'view_reports', 'reports'], [boss.userId, 'view_video', id],
  ]);
});

test('a copyright report must hold the whole notice; other reports stay short', async (t) => {
  const { h, boss } = await setup(t);
  const { watchId } = await h.liveRow({});
  const send = (copyright: unknown) => h.report({ clip: watchId, reason: 'copyright', copyright });

  await send(undefined).expect(400);
  await send(null).expect(400);
  for (const field of Object.keys(CLAIM)) {
    const res = await send({ ...CLAIM, [field]: undefined }).expect(400);
    assert.equal(code(res), 'invalid_request', field);
  }
  for (const bad of [
    { goodFaith: false }, { accurate: false }, { accurate: 'yes' }, { signature: '   ' }, { email: 'not an address' },
    { phone: '1'.repeat(41) }, { work: 'x'.repeat(2001) }, { name: 7 },
  ]) await send({ ...CLAIM, ...bad }).expect(400);
  assert.equal((await h.db.query('SELECT * FROM reports')).rows.length, 0);

  const sent = (await send({ ...CLAIM, extra: 'dropped' }).expect(201)).body;
  await h.report({ clip: watchId, reason: 'privacy' }).expect(201);
  await h.report({ clip: watchId, reason: 'other', copyright: CLAIM }).expect(201);
  const list = (await boss.client.get('/api/admin/reports').expect(200)).body.reports;
  assert.deepEqual(list.find((r) => r.ticket === sent.ticket).copyright, CLAIM);
  assert.deepEqual(list.filter((r) => r.copyright).length, 1);
  for (const body of [sent, (await h.api().get(`/api/reports/${sent.ticket}`).expect(200)).body]) {
    assert.doesNotMatch(JSON.stringify(body), /Ada|Sample Street|example\.org|comet/);
  }
  assert.doesNotMatch(JSON.stringify(await h.audit()), /Ada|Sample Street|example\.org|comet/);
});

test('a year after a report is closed, its contact details and words are deleted', async (t) => {
  const { h, file, decide, row } = await setup(t);
  const { id } = await h.liveRow({});
  const notice = await file(id, 'copyright', { details: 'MY WORDS', contact: 'me@example.org' });
  const unmatched = await file('https://example.org/elsewhere', 'other', { details: 'MY WORDS', contact: 'me@example.org' });
  await decide(notice, 'keep', { note: 'NOTE' }).expect(200);
  await decide(unmatched, 'close').expect(200);
  const open = await file(id, 'other', { details: 'MY WORDS' });
  const age = (ticket: string, days: number) =>
    h.db.query('UPDATE reports SET decided_at = $2 WHERE ticket = $1', [ticket, new Date(h.clock().getTime() - days * DAY)]);

  await age(notice, 364);
  await age(unmatched, 367);
  await h.services().runRetention();
  assert.equal((await row('reports', 'ticket', notice)).details, 'MY WORDS', 'not yet');
  const gone = await row('reports', 'ticket', unmatched);
  assert.deepEqual([gone.details, gone.contact, gone.url, gone.note], [null, null, null, null]);

  await age(notice, 367);
  await h.db.query(`UPDATE reports SET created_at = $2 WHERE ticket = $1`, [open, new Date(h.clock().getTime() - 900 * DAY)]);
  await h.services().runRetention();
  const old = await row('reports', 'ticket', notice);
  assert.deepEqual([old.details, old.contact, old.url, old.note, old.copyright, old.cybertip_report], [null, null, null, null, null, null]);
  assert.deepEqual([old.ticket, old.clip_id, old.reason, old.state], [notice, id, 'copyright', 'kept']);
  assert.ok(old.created_at && old.due_at && old.decided_at && old.redacted_at);
  assert.equal((await row('reports', 'ticket', open)).details, 'MY WORDS', 'an open report is left alone');
  assert.equal((await h.api().get(`/api/reports/${notice}`).expect(200)).body.state, 'kept');

  await h.services().runRetention();
  assert.deepEqual((await h.audit()).filter((e) => e.action === 'report_details_deleted').map((e) => e.target), [unmatched, notice]);
});
