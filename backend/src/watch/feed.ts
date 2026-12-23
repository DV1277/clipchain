// The public feed. A clip's score and level leave the server only for someone
// who has already called it: the browser tools would show anything sent.
import type { CallLevel, CallTally, FeedItem, FeedResponse, FeedSort, Reveal } from '../../../shared/watch.ts';
import { classOfScore } from '../../../shared/rarity.ts';
import { ApiError } from '../lib/errors.ts';
import { CATEGORIES, clipId, invalid, oneOf } from '../lib/validate.ts';

const PAGE = 10;
const TALLY_AFTER = 10;

// What makes a share visible to everyone.
const VISIBLE = `s.state = 'live' AND c.deleted_at IS NULL AND c.watch_hidden_at IS NULL AND c.status = 'scored'`;

// Never two in a row from one person: each place takes the first clip left that
// is not by whoever came before. When only that person's clips are left they
// wait for someone else to post. This is the rule written over a whole list;
// `walk` below follows it through the database a page at a time, and the tests
// hold the two to each other.
function spread<T extends { person: string }>(rows: T[]): T[] {
  const queues = new Map<string, { row: T; at: number }[]>();
  rows.forEach((row, at) => {
    if (!queues.has(row.person)) queues.set(row.person, []);
    queues.get(row.person).push({ row, at });
  });
  const out: T[] = [];
  let last: string | null = null;
  for (;;) {
    let next: { row: T; at: number }[] | null = null;
    for (const [person, queue] of queues) {
      if (person !== last && queue.length && (!next || queue[0].at < next[0].at)) next = queue;
    }
    if (!next) return out;
    const { row } = next.shift();
    out.push(row);
    last = row.person;
  }
}

// Who posted a share.
const PERSON = `COALESCE('u:' || c.user_id, 'e:' || c.example_credit, 'c:' || c.id::text)`;
const RANK = 'COALESCE(s.rank_x10, -1)';
const ORDER = {
  newest: 's.live_at DESC, s.public_id',
  rarest: `${RANK} DESC, s.live_at DESC, s.public_id`,
};
const AHEAD = 3 * PAGE; // how many clips are read at a time

// A share and its place in the order. The time is kept as text, which keeps its
// microseconds.
interface Mark { id: string; person: string; at: string; rank: number }
const MARK = `s.public_id AS id, ${PERSON} AS person, s.live_at::text AS at, ${RANK} AS rank`;

// "Comes after `mark`" as SQL. `add` takes a value and gives its placeholder.
function after(sort: FeedSort, mark: Mark, add: (value: unknown) => string): string {
  const at = `${add(mark.at)}::timestamptz`;
  const later = `(s.live_at < ${at} OR (s.live_at = ${at} AND s.public_id > ${add(mark.id)}::uuid))`;
  if (sort === 'newest') return later;
  const rank = `${add(mark.rank)}::int`;
  return `(${RANK} < ${rank} OR (${RANK} = ${rank} AND ${later}))`;
}

// Where a reader is. Every clip up to `frontier` has been shown, except those of
// one person that are waiting for their turn: theirs after `held`. There is
// only ever one such person, because a clip is passed over only for being by
// whoever came just before, and that person's next clip is taken as soon as
// anyone else's has been.
interface Place { last: Mark | null; frontier: Mark | null; held: Mark | null }

// Follows `spread` from `start`. `find` reads shares in the feed's order.
function walk(find, start: Place) {
  let { last, frontier, held } = start;
  let waiting: Mark[] | null = held ? null : []; // null: to be read
  let ahead: Mark[] = []; // read, and after the frontier
  let more = true;

  async function next(): Promise<Mark | null> {
    waiting ??= await find({ person: held.person, after: held, before: frontier, limit: PAGE + 1 });
    if (waiting.length && waiting[0].person !== last?.person) {
      held = last = waiting.shift();
      return last;
    }
    if (!ahead.length && more) {
      ahead = await find({ after: frontier, limit: AHEAD });
      more = ahead.length === AHEAD;
    }
    const at = ahead.findIndex((row) => row.person !== last?.person);
    let row = ahead[at];
    let passed = at > 0;
    if (at >= 0) ahead.splice(0, at + 1);
    else {
      if (!more) return null; // only that person's clips are left
      // One person posted all of these. Skip straight to anybody else.
      [row] = await find({ after: ahead.at(-1) ?? frontier, notPerson: last.person, limit: 1 });
      if (!row) return null;
      passed = true;
      ahead = [];
    }
    // What was passed over is by whoever came last, and waits.
    if (!waiting.length) held = passed ? last : null;
    if (passed) waiting = null;
    frontier = last = row;
    return row;
  }

  return { next, place: (): Place => ({ last, frontier, held }) };
}

// The cursor names clips by their watch ids and says when the first page was
// read. It holds no score: in "rarest" order that would give one away. Usually
// it is the last clip and the time; when someone's clips are waiting, also how
// far the feed has been read and where their wait began.
interface Cursor { last: string; frontier: string; held: string | null; asOf: Date }
const encodeCursor = ({ last, frontier, held }: Place, asOf: Date) => Buffer.from(JSON.stringify(
  !held && frontier.id === last.id ? [last.id, asOf.getTime()] : [last.id, asOf.getTime(), frontier.id, held?.id ?? null],
)).toString('base64url');
function decodeCursor(value: unknown): Cursor {
  try {
    const [last, time, frontier = last, held = null] = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'));
    if (Number.isSafeInteger(time) && time > 0 && time < 1e14) {
      return { last: clipId(last), frontier: clipId(frontier), held: held === null ? null : clipId(held), asOf: new Date(time) };
    }
  } catch { /* fall through */ }
  throw invalid('cursor is not valid.');
}

function createFeed({ db, files, clock }) {
  const { publicStore } = files;

  // How each of these clips has been called, for those `userId` has called.
  async function reveals(userId: string | null, rows: { clip_id: string; score_x10: number }[]): Promise<Map<string, Reveal>> {
    const out = new Map<string, Reveal>();
    if (!userId || !rows.length) return out;
    const ids = rows.map((row) => row.clip_id);
    const { rows: mine } = await db.query(
      'SELECT clip_id, level FROM calls WHERE user_id = $1 AND clip_id = ANY($2::uuid[])', [userId, ids]);
    if (!mine.length) return out;
    const { rows: counts } = await db.query(
      `SELECT clip_id, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE level = 'rare')::int AS rare
       FROM calls WHERE clip_id = ANY($1::uuid[]) GROUP BY clip_id`,
      [mine.map((call) => call.clip_id)],
    );
    const tallies = new Map<string, CallTally>(counts.map((c) => [c.clip_id, { total: c.total, rare: c.rare, seen: c.total - c.rare }]));
    for (const { clip_id, level } of mine) {
      const score = rows.find((row) => row.clip_id === clip_id).score_x10 / 10;
      const tally = tallies.get(clip_id);
      out.set(clip_id, {
        yourCall: level, clipId: clip_id, score, level: classOfScore(score).id,
        calls: tally.total >= TALLY_AFTER ? tally : null,
      });
    }
    return out;
  }

  // The clips a cursor names, wherever they are now: one taken down since still
  // marks its place. Null when a place can no longer be told.
  async function placeOf(cursor: Cursor): Promise<Place | null> {
    const ids = [cursor.last, cursor.frontier, cursor.held].filter(Boolean);
    const { rows } = await db.query(
      `SELECT ${MARK} FROM shares s JOIN clips c ON c.id = s.clip_id WHERE s.public_id = ANY($1::uuid[]) AND s.live_at IS NOT NULL`,
      [ids],
    );
    const marks = new Map<string, Mark>((rows as Mark[]).map((row) => [row.id, row]));
    if (!ids.every((id) => marks.has(id))) return null;
    return { last: marks.get(cursor.last), frontier: marks.get(cursor.frontier), held: marks.get(cursor.held) ?? null };
  }

  async function page(query, userId: string | null): Promise<FeedResponse> {
    const sort = oneOf(query.sort ?? 'newest', 'sort', ['newest', 'rarest']) as FeedSort;
    const kind = query.kind === undefined ? null : oneOf(query.kind, 'kind', CATEGORIES);
    const cursor = query.cursor === undefined ? null : decodeCursor(query.cursor);
    const asOf = cursor?.asOf ?? clock();
    const start = cursor ? await placeOf(cursor) : { last: null, frontier: null, held: null };
    if (!start) return { items: [], nextCursor: null };

    // Visible shares of this feed, in its order.
    async function find(want: { after?: Mark; before?: Mark; person?: string; notPerson?: string; limit: number }): Promise<Mark[]> {
      const params: unknown[] = [asOf, kind];
      const add = (value: unknown) => `$${params.push(value)}`;
      let where = `${VISIBLE} AND s.live_at <= $1 AND ($2::text IS NULL OR c.category = $2)`;
      if (want.after) where += ` AND ${after(sort, want.after, add)}`;
      if (want.before) where += ` AND NOT ${after(sort, want.before, add)} AND s.public_id <> ${add(want.before.id)}::uuid`;
      if (want.person !== undefined) where += ` AND ${PERSON} = ${add(want.person)}`;
      if (want.notPerson !== undefined) where += ` AND ${PERSON} <> ${add(want.notPerson)}`;
      const { rows } = await db.query(
        `SELECT ${MARK} FROM shares s JOIN clips c ON c.id = s.clip_id
         WHERE ${where} ORDER BY ${ORDER[sort]} LIMIT ${add(want.limit)}`,
        params,
      );
      return rows as Mark[];
    }

    const reader = walk(find, start);
    const ids: string[] = [];
    while (ids.length < PAGE) {
      const row = await reader.next();
      if (!row) break;
      ids.push(row.id);
    }
    const end = reader.place();
    const more = ids.length === PAGE && Boolean(await reader.next());

    const { rows } = await db.query(
      `SELECT s.public_id, s.clip_id, s.title, s.place, s.video_key, s.poster_key,
         c.user_id, c.category, c.flashes, c.is_example, c.example_credit, c.example_licence, c.example_source,
         c.score_x10, u.handle
       FROM shares s JOIN clips c ON c.id = s.clip_id LEFT JOIN users u ON u.id = c.user_id
       WHERE s.public_id = ANY($1::uuid[]) AND ${VISIBLE}`,
      [ids],
    );
    const found = new Map<string, any>((rows as any[]).map((row) => [row.public_id, row]));
    const called = await reveals(userId, rows as any[]);
    const items: FeedItem[] = ids.filter((id) => found.has(id)).map((id) => {
      const row = found.get(id);
      return {
        watchId: row.public_id,
        videoUrl: publicStore.url(row.video_key),
        posterUrl: publicStore.url(row.poster_key),
        title: row.title,
        handle: row.handle ?? null,
        place: row.place,
        category: row.category,
        // Unknown counts as flashing: it only means waiting for a tap.
        flashes: row.flashes !== false,
        isExample: row.is_example,
        credit: row.is_example ? { author: row.example_credit, licence: row.example_licence, sourceUrl: row.example_source } : null,
        isOwn: Boolean(userId) && row.user_id === userId,
        reveal: called.get(row.clip_id) ?? null,
      };
    });
    return { items, nextCursor: more ? encodeCursor(end, asOf) : null };
  }

  // A clip that can be seen in Watch, by its watch id or its clip id.
  async function visible(id: string) {
    const { rows: [row] } = await db.query(
      `SELECT s.clip_id, c.user_id, c.score_x10 FROM shares s JOIN clips c ON c.id = s.clip_id
       WHERE (s.public_id = $1 OR s.clip_id = $1) AND ${VISIBLE}`,
      [clipId(id)],
    );
    if (!row) throw new ApiError(404, 'not_found', 'This clip is not in Watch.');
    return row;
  }

  // The first call stands. A guess is only ever recorded: it changes no score
  // and no bounty.
  async function call(row, userId: string, level: CallLevel): Promise<Reveal> {
    await db.query(
      'INSERT INTO calls (user_id, clip_id, level, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, clip_id) DO NOTHING',
      [userId, row.clip_id, level, clock()],
    );
    return (await reveals(userId, [row])).get(row.clip_id);
  }

  return { page, visible, call };
}

export { createFeed, spread, walk, VISIBLE, PAGE, TALLY_AFTER };
