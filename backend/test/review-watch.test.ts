// Watch: guesses that follow their account, bounties of clips taken down, and
// a feed that is read a page at a time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newWallet, unique } from './helpers/app.ts';
import { code } from './helpers/auth.ts';
import { watchHarness } from './helpers/watch.ts';
import { spread, walk } from '../src/watch/feed.ts';

// ---- guesses ------------------------------------------------------------------------

const call = (h, client, watchId: string, level: string) => client.post(`/api/clips/${watchId}/call`).send({ level });
const calls = async (h) => (await h.db.query('SELECT user_id, clip_id, level FROM calls ORDER BY clip_id, user_id')).rows;

test('a guess made before signing in moves to the account, which keeps its own', async (t) => {
  const h = await watchHarness(t);
  const [a, b] = [await h.liveRow({ credit: 'a' }), await h.liveRow({ credit: 'b' })];
  const wallet = newWallet();
  const account = h.browser();
  const { userId } = await h.signInWallet(account, wallet);
  await call(h, account, a.watchId, 'seen').expect(200);

  // The same person, signed out, guesses both clips and then signs in.
  const client = h.browser();
  await call(h, client, a.watchId, 'rare').expect(200);
  await call(h, client, b.watchId, 'rare').expect(200);
  await h.signInWallet(client, wallet);

  assert.equal((await call(h, client, a.watchId, 'rare').expect(200)).body.yourCall, 'seen', 'the account’s guess stands');
  assert.equal((await call(h, client, b.watchId, 'seen').expect(200)).body.yourCall, 'rare', 'the guess came along');
  assert.deepEqual((await calls(h)).map((row) => row.user_id), [userId, userId]);
});

test('joining accounts keeps their guesses, so no clip can be guessed again', async (t) => {
  const h = await watchHarness(t);
  const [a, b] = [await h.liveRow({ credit: 'a' }), await h.liveRow({ credit: 'b' })];
  const other = h.browser();
  const { userId: otherId, wallet } = await h.signInWallet(other);
  await call(h, other, a.watchId, 'rare').expect(200);
  await call(h, other, b.watchId, 'rare').expect(200);
  await h.ownClip(otherId); // it has a clip, so joining asks first
  const keep = await h.person('keep');
  await call(h, keep.client, a.watchId, 'seen').expect(200);

  const asked = await h.verify(keep.client, await h.siws(keep.client, wallet, { purpose: 'add-wallet' })).expect(200);
  await keep.client.post('/api/me/wallets/join').send({ joinToken: asked.body.joinToken }).expect(200);
  assert.deepEqual(
    Object.fromEntries((await calls(h)).map((row) => [row.clip_id, [row.user_id, row.level]])),
    { [a.id]: [keep.userId, 'seen'], [b.id]: [keep.userId, 'rare'] },
  );
});

test('an empty wallet account that goes away leaves its guesses behind', async (t) => {
  const h = await watchHarness(t);
  const { id, watchId } = await h.liveRow({ credit: 'a' });
  const other = h.browser();
  const { wallet } = await h.signInWallet(other);
  await call(h, other, watchId, 'rare').expect(200);
  const client = h.browser();
  await h.signInEmail(client, 'e@example.com');
  const { user } = await h.me(client);
  await h.verify(client, await h.siws(client, wallet, { purpose: 'add-wallet' })).expect(200);
  assert.deepEqual(await calls(h), [{ user_id: user.id, clip_id: id, level: 'rare' }]);
});

// ---- bounties of clips taken down ----------------------------------------------------

test('a clip taken down after a report is not paid; an open report alone changes nothing', async (t) => {
  const h = await watchHarness(t);
  const boss = await h.admin();
  const wallet = newWallet();
  const [down, open] = [await h.submit(unique(), wallet), await h.submit(unique(), wallet)];
  for (const clip of [down, open]) await h.claimant(clip.id, wallet);

  const ticket = (await h.report({ clip: down.id, reason: 'copyright' }).expect(201)).body.ticket;
  await h.report({ clip: open.id, reason: 'intimate_image' }).expect(201);
  const headers = await h.claimant(down.id, wallet);
  // A link made before the decision does not get round it.
  const link = await h.api().post('/api/handoffs').set(headers).send({ clipId: down.id }).expect(201);
  await boss.client.post(`/api/admin/reports/${ticket}`).send({ action: 'take_down' }).expect(200);

  assert.equal(code(await h.claim(down.id, wallet)), 'clip_blocked');
  assert.equal(code(await h.api().post('/api/handoffs').set(headers).send({ clipId: down.id }).expect(409)), 'clip_blocked');
  assert.equal(code(await h.api().get(`/api/handoffs/${link.body.code}`).expect(409)), 'clip_blocked');
  assert.equal(h.driver.landed.length, 0);
  // Taken down, so only its owner still sees the result.
  await h.api().get(`/api/clips/${down.id}`).expect(404);
  assert.equal((await h.api().get(`/api/clips/${down.id}`).set(headers).expect(200)).body.payout.eligible, false);
  const chain = (await h.api().get('/api/clips?filter=to_claim').set(headers).expect(200)).body;
  assert.deepEqual(chain.clips.map((clip) => clip.id), [open.id]);
  assert.equal(chain.unclaimed.count, 1);

  assert.equal((await h.claim(open.id, wallet)).status, 200);
  assert.equal(h.driver.landed.length, 1);
});

// ---- the feed, a page at a time -------------------------------------------------------

// A repeatable random number from 0 up to 1.
function dice(seed: number) {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

// Posters for `count` clips: a few people, with long runs by one of them.
function posters(roll: () => number, count: number): string[] {
  const people = 1 + Math.floor(roll() * 5);
  const out: string[] = [];
  while (out.length < count) {
    const person = `p${Math.floor(roll() * people)}`;
    const run = roll() < 0.15 ? 1 + Math.floor(roll() * 90) : 1;
    for (let i = 0; i < run && out.length < count; i++) out.push(person);
  }
  return out;
}

test('walking the feed a page at a time gives the order of the whole list', async () => {
  const PAGE = 10;
  for (let seed = 1; seed <= 1500; seed++) {
    const roll = dice(seed);
    const rows = posters(roll, Math.floor(roll() * 130)).map((person, i) => ({ id: `c${i}`, person, i }));
    // What feed.ts asks of the database, over the list.
    const find = async (want) => rows.filter((row) => (!want.after || row.i > want.after.i)
      && (!want.before || row.i < want.before.i)
      && (want.person === undefined || row.person === want.person)
      && (want.notPerson === undefined || row.person !== want.notPerson)).slice(0, want.limit);

    const got: string[] = [];
    let place = { last: null, frontier: null, held: null };
    for (let more = true; more;) {
      const reader = walk(find, place);
      let n = 0;
      for (; n < PAGE; n++) {
        const row = await reader.next();
        if (!row) break;
        got.push(row.id);
      }
      place = reader.place();
      more = n === PAGE && Boolean(await reader.next());
    }
    assert.deepEqual(got, spread(rows).map((row) => row.id), `seed ${seed}`);
  }
});

test('the feed reads only what a page needs, in the same order as before', async (t) => {
  const h = await watchHarness(t);
  const start = h.clock().getTime() - 1_000_000;
  const roll = dice(7);
  // A burst by one person in the middle, longer than a read.
  const people = [...posters(roll, 40), ...Array(45).fill('p0'), ...posters(roll, 40)];
  const accounts = new Map<string, string>();
  for (const person of new Set(people)) accounts.set(person, (await h.person()).userId);
  const rows = [];
  for (let i = 0; i < people.length; i++) {
    const at = start + Math.floor(roll() * 60) * 1000; // many at the same instant
    const scoreX10 = 60 + Math.floor(roll() * 5);
    const { watchId } = await h.liveRow({ userId: accounts.get(people[i]), at: new Date(at), scoreX10 });
    rows.push({ watchId, person: people[i], at });
  }

  const newest = (a, b) => b.at - a.at || (a.watchId < b.watchId ? -1 : 1);
  const { query } = h.db;
  let most = 0;
  h.db.query = async (sql, params) => {
    const result = await query(sql, params);
    most = Math.max(most, result.rows.length);
    return result;
  };
  const got: string[] = [];
  let cursor = null;
  do {
    const body = await h.feed(h.browser(), cursor ? `?cursor=${cursor}` : '');
    assert.doesNotMatch(Buffer.from(body.nextCursor ?? 'W10', 'base64url').toString(), /\b6[0-4]\b/);
    got.push(...body.items.map((item) => item.watchId));
    cursor = body.nextCursor;
  } while (cursor);
  assert.deepEqual(got, spread([...rows].sort(newest)).map((row) => row.watchId));
  h.db.query = query;
  assert.ok(most <= 30, `one query returned ${most} of ${rows.length} shares`);
});
