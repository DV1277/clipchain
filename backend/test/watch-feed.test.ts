// The public feed and guessing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { code } from './helpers/auth.ts';
import { watchHarness } from './helpers/watch.ts';
import { spread } from '../src/watch/feed.ts';

const HOUR = 60 * 60 * 1000;

// Every page, following the cursor.
async function all(h, client, query = '') {
  const items = [];
  const pages = [];
  let cursor = null;
  do {
    const parts = [query, cursor && `cursor=${cursor}`].filter(Boolean).join('&');
    const body = await h.feed(client, parts && `?${parts}`);
    pages.push(body);
    items.push(...body.items);
    cursor = body.nextCursor;
  } while (cursor);
  return { items, pages };
}

test('the feed never holds the score, level or clip id of a clip you have not called', async (t) => {
  const h = await watchHarness(t);
  const a = await h.liveRow({ scoreX10: 83, credit: 'Ada' });
  const b = await h.liveRow({ scoreX10: 97, credit: 'Bo' });
  const viewer = h.browser();
  const clean = (item) => {
    assert.equal(item.reveal, null);
    const sent = JSON.stringify(item);
    assert.doesNotMatch(sent, /"score|"level"|"receipt"|"rank|extreme|once_in/i);
    assert.ok(!sent.includes(a.id) && !sent.includes(b.id), 'the clip id would give the score away');
    assert.deepEqual(Object.keys(item).sort(), ['category', 'credit', 'flashes', 'handle', 'isExample', 'isOwn', 'place', 'posterUrl', 'reveal', 'title', 'videoUrl', 'watchId']);
  };
  (await all(h, viewer)).items.forEach(clean);

  const reveal = (await viewer.post(`/api/clips/${a.watchId}/call`).send({ level: 'rare' }).expect(200)).body;
  assert.deepEqual(reveal, { yourCall: 'rare', clipId: a.id, score: 8.3, level: 'rare', calls: null });
  const items = (await h.feed(viewer)).items;
  assert.deepEqual(items.find((i) => i.watchId === a.watchId).reveal, reveal);
  clean(items.find((i) => i.watchId === b.watchId));
  // Someone else still sees nothing.
  (await h.feed()).items.forEach(clean);
});

test('one call per person, how others called it only from 10, and no score changes', async (t) => {
  const h = await watchHarness(t);
  const { id, watchId } = await h.liveRow({ scoreX10: 80 });
  const before = (await h.db.query('SELECT * FROM clips WHERE id = $1', [id])).rows[0];
  const first = h.browser();
  const call = (client, level) => client.post(`/api/clips/${watchId}/call`).send({ level });

  await call(first, 'maybe').expect(400);
  assert.equal((await h.db.query('SELECT * FROM users')).rows.length, 0, 'no temporary account for a bad request');
  assert.equal((await call(first, 'seen').expect(200)).body.yourCall, 'seen');
  assert.equal((await call(first, 'rare').expect(200)).body.yourCall, 'seen', 'the first call stands');
  // By the clip id too, which only someone who has its link holds.
  await first.post(`/api/clips/${id}/call`).send({ level: 'rare' }).expect(200);
  assert.equal((await h.db.query('SELECT * FROM calls')).rows.length, 1);
  assert.equal((await h.db.query('SELECT * FROM users WHERE is_temporary')).rows.length, 1);

  for (let i = 0; i < 8; i++) assert.equal((await call(h.browser(), 'rare').expect(200)).body.calls, null);
  const tenth = (await call(h.browser(), 'rare').expect(200)).body;
  assert.deepEqual(tenth.calls, { total: 10, rare: 9, seen: 1 });
  assert.deepEqual((await call(first, 'seen').expect(200)).body.calls, tenth.calls);
  assert.deepEqual((await h.db.query('SELECT * FROM clips WHERE id = $1', [id])).rows[0], before);
});

test('a guess made before signing in does not stand in the way of signing in', async (t) => {
  const h = await watchHarness(t);
  const { watchId } = await h.liveRow({});
  const client = h.browser();
  await client.post(`/api/clips/${watchId}/call`).send({ level: 'rare' }).expect(200);
  const { userId } = await h.signInWallet(client);
  // The temporary account is gone and its guess moved, so nobody counts twice
  // and nobody guesses again after seeing the score.
  assert.deepEqual((await h.db.query('SELECT * FROM users WHERE is_temporary')).rows, []);
  assert.deepEqual((await h.db.query('SELECT user_id, level FROM calls')).rows, [{ user_id: userId, level: 'rare' }]);
  assert.equal((await h.feed(client)).items[0].reveal.yourCall, 'rare');
});

test('you cannot guess your own clip, or one that is not in Watch', async (t) => {
  const h = await watchHarness(t);
  const owner = await h.person('me');
  const { watchId, id } = await h.liveRow({ userId: owner.userId });
  assert.equal(code(await owner.client.post(`/api/clips/${watchId}/call`).send({ level: 'rare' }).expect(409)), 'own_clip');
  assert.equal((await h.feed(owner.client)).items[0].isOwn, true);
  await h.db.query(`UPDATE shares SET state = 'taken_down'`);
  await h.browser().post(`/api/clips/${watchId}/call`).send({ level: 'rare' }).expect(404);
  await h.browser().post(`/api/clips/${id}/call`).send({ level: 'rare' }).expect(404);
  await h.browser().post('/api/clips/nonsense/call').send({ level: 'rare' }).expect(400);
});

test('ten at a time, newest first, never two in a row from one person', async (t) => {
  const h = await watchHarness(t);
  const [ann, ben, cat] = [await h.person('ann'), await h.person('ben'), await h.person('cat')];
  const made: string[] = [];
  const add = async (userId, hoursAgo) => made.push((await h.liveRow({ userId, at: new Date(h.clock().getTime() - hoursAgo * HOUR) })).watchId);
  // Ann posts a burst, then the others.
  for (let i = 0; i < 12; i++) await add(ann.userId, i);
  for (let i = 0; i < 8; i++) await add(ben.userId, 20 + i);
  for (let i = 0; i < 4; i++) await add(cat.userId, 40 + i);

  const { items, pages } = await all(h, h.browser());
  assert.deepEqual(pages.map((p) => p.items.length), [10, 10, 4]);
  assert.equal(new Set(items.map((i) => i.watchId)).size, 24);
  for (let i = 1; i < items.length; i++) assert.notEqual(items[i].handle, items[i - 1].handle, `at ${i}`);
  assert.equal(items[0].watchId, made[0]);

  // A clip posted while someone is reading waits for a refresh.
  const second = await h.feed(h.browser(), `?cursor=${pages[0].nextCursor}`);
  h.advance(1000);
  await add(cat.userId, -0.0001);
  assert.deepEqual((await h.feed(h.browser(), `?cursor=${pages[0].nextCursor}`)).items, second.items);
  // The last clip read is taken down: the next page still follows on.
  await h.db.query(`UPDATE shares SET state = 'taken_down' WHERE public_id = $1`, [pages[0].items.at(-1).watchId]);
  assert.ok((await h.feed(h.browser(), `?cursor=${pages[0].nextCursor}`)).items.length >= 9);
});

test('only one person’s clips left: the rest wait', () => {
  const rows = ['a', 'a', 'b', 'a', 'a'].map((person, i) => ({ person, i }));
  assert.deepEqual(spread(rows).map((r) => r.i), [0, 2, 1]);
});

test('no order follows the scores; one kind of clip, and a cursor that holds no score', async (t) => {
  const h = await watchHarness(t);
  const made: string[] = [];
  for (let i = 0; i < 12; i++) {
    const at = new Date(h.clock().getTime() - (12 - i) * HOUR);
    // The rarest were posted in the middle, so no date order looks like a score order.
    const { watchId } = await h.liveRow({ scoreX10: 60 + ((i * 5) % 12) * 3, at, credit: `c${i}`, category: i % 2 ? 'Wildlife' : 'Weather' });
    made.unshift(watchId);
  }
  const viewer = h.browser();
  await viewer.get('/api/feed?sort=rarest').expect(400);
  const { items, pages } = await all(h, viewer);
  assert.deepEqual(items.map((i) => i.watchId), made, 'by date alone');
  assert.deepEqual((await all(h, viewer, 'sort=newest')).items.map((i) => i.watchId), made);
  const cursor = JSON.parse(Buffer.from(pages[0].nextCursor, 'base64url').toString());
  assert.equal(cursor.length, 2);
  assert.equal(cursor[0], items[9].watchId);

  const wild = (await all(h, viewer, 'kind=Wildlife')).items;
  assert.equal(wild.length, 6);
  assert.ok(wild.every((i) => i.category === 'Wildlife' && i.isExample && i.credit.licence === 'CC0'));
  await viewer.get('/api/feed?sort=oldest').expect(400);
  await viewer.get('/api/feed?kind=Cats').expect(400);
  await viewer.get('/api/feed?cursor=abc').expect(400);
});

test('examples from one source are not one person: all are shown, and real people still take turns', async (t) => {
  const h = await watchHarness(t);
  const [ann, ben] = [await h.person('ann'), await h.person('ben')];
  const made: { watchId: string; who: string }[] = [];
  const add = async (who: string, hoursAgo: number, input: object) => {
    const at = new Date(h.clock().getTime() - hoursAgo * HOUR);
    made.push({ watchId: (await h.liveRow({ ...input, at })).watchId, who });
  };
  // Twelve examples with one credit, then two of Ann's in a row, then one of Ben's.
  for (let i = 0; i < 12; i++) await add('example', i, { credit: 'NASA' });
  await add('ann', 20, { userId: ann.userId });
  await add('ann', 21, { userId: ann.userId });
  await add('ben', 22, { userId: ben.userId });

  const { items, pages } = await all(h, h.browser());
  assert.deepEqual(pages.map((p) => p.items.length), [10, 5]);
  const order = items.map((i) => i.watchId);
  assert.deepEqual(order.slice(0, 12), made.slice(0, 12).map((m) => m.watchId), 'examples follow one another');
  assert.deepEqual(order.slice(12), [made[12], made[14], made[13]].map((m) => m.watchId), 'Ann waits for someone else');
});

test('guesses are limited to 200 an hour per address', async (t) => {
  const h = await watchHarness(t, { rateLimits: true });
  const { watchId } = await h.liveRow({});
  const client = h.browser();
  let last;
  for (let i = 0; i < 201; i++) last = await client.post(`/api/clips/${watchId}/call`).send({ level: 'rare' });
  assert.equal(last.status, 429);
});
