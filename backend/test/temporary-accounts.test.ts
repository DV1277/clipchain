// Retention deletes week-old temporary accounts that hold nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { unique } from './helpers/app.ts';
import { createAuthHarness } from './helpers/auth.ts';
import { removeTemporaryAccounts } from '../src/clips/retention.ts';

const DAY = 24 * 60 * 60 * 1000;

async function harness(t) {
  const h = await createAuthHarness();
  t.after(() => h.close());
  return h;
}

// A browser that uploaded signed out, so it has a temporary account and one
// upload it never submitted.
async function visitor(h) {
  const client = h.browser();
  const clipId = await h.uploadWith(client);
  const id = (await h.me(client)).user.id;
  return { client, clipId, id };
}
async function scored(h, who) {
  await who.client.post(`/api/clips/${who.clipId}/score`).send({ confirmed: true }).expect(202);
  await h.services().pipeline.idle();
}
const users = async (h) => (await h.rows('SELECT id FROM users')).map((row) => row.id).sort();
const sessionsOf = async (h, id) => (await h.rows('SELECT id FROM sessions WHERE user_id = $1', [id])).length;

test('a week-old temporary account with nothing is deleted, with its sessions', async (t) => {
  const h = await harness(t);
  const abandoned = await visitor(h);
  const deleted = await visitor(h);
  await scored(h, deleted);
  await deleted.client.delete(`/api/clips/${deleted.clipId}`).expect(200);
  const kept = await visitor(h);
  await scored(h, kept);
  const person = h.browser();
  const { userId } = await h.signInWallet(person);

  h.advance(6 * DAY);
  await h.services().runRetention();
  assert.equal((await users(h)).length, 4);
  assert.equal(await sessionsOf(h, abandoned.id), 1);

  h.advance(2 * DAY);
  await h.services().runRetention();
  assert.deepEqual(await users(h), [kept.id, userId].sort());
  for (const gone of [abandoned, deleted]) {
    assert.equal(await sessionsOf(h, gone.id), 0);
    await gone.client.get('/api/me').expect(401);
    // The row stays, without an owner, as when an account is deleted.
    const [row] = await h.rows('SELECT user_id FROM clips WHERE id = $1', [gone.clipId]);
    assert.equal(row.user_id, null);
  }
  await kept.client.get('/api/me').expect(200);
  assert.equal((await h.rows('SELECT user_id FROM clips WHERE id = $1', [kept.clipId]))[0].user_id, kept.id);
});

test('an old temporary account in the middle of an upload is left alone', async (t) => {
  const h = await harness(t);
  const who = await visitor(h);
  h.advance(8 * DAY);
  const second = await h.uploadWith(who.client);
  await h.services().runRetention();
  assert.deepEqual(await users(h), [who.id]);
  await who.client.post(`/api/clips/${second}/score`).send({ confirmed: true }).expect(202);
  await h.services().pipeline.idle();
});

test('accounts are deleted in batches until none are left', async (t) => {
  const h = await harness(t);
  for (let i = 0; i < 5; i++) {
    await h.rows(
      `INSERT INTO users (id, name, email, is_temporary, created_at) VALUES ($1, '', $1 || '@temporary.invalid', true, $2)`,
      [`temp-${i}`, new Date(h.clock().getTime() - 8 * DAY)],
    );
  }
  await h.rows(`INSERT INTO users (id, name, email) VALUES ('new', '', 'n@wallet.invalid')`);
  assert.equal(await removeTemporaryAccounts(h.db, h.clock(), 2), 5);
  assert.deepEqual(await users(h), ['new']);
  assert.equal(await removeTemporaryAccounts(h.db, h.clock(), 2), 0);
  // Videos are still what retention reports.
  await h.submit(unique(), null);
  h.advance(31 * DAY);
  assert.equal(await h.services().runRetention(), 1);
});
