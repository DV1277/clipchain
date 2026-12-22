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
// wait for someone else to post.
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

// The cursor names the last clip and when the first page was read. It holds no
// score: in "rarest" order that would give one away.
const encodeCursor = (watchId: string, asOf: Date) => Buffer.from(JSON.stringify([watchId, asOf.getTime()])).toString('base64url');
function decodeCursor(value: unknown): { after: string; asOf: Date } {
  try {
    const [watchId, time] = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'));
    if (Number.isSafeInteger(time) && time > 0 && time < 1e14) return { after: clipId(watchId), asOf: new Date(time) };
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

  async function page(query, userId: string | null): Promise<FeedResponse> {
    const sort = oneOf(query.sort ?? 'newest', 'sort', ['newest', 'rarest']) as FeedSort;
    const kind = query.kind === undefined ? null : oneOf(query.kind, 'kind', CATEGORIES);
    const { after, asOf } = query.cursor === undefined ? { after: null, asOf: clock() } : decodeCursor(query.cursor);

    // Only what ordering needs, for every clip. The last clip of the page before
    // stays in even if it has gone, to mark the place.
    const { rows: all }: { rows: any[] } = await db.query(
      `SELECT s.public_id, (${VISIBLE} AND s.live_at <= $1 AND ($2::text IS NULL OR c.category = $2)) AS shown,
         COALESCE('u:' || c.user_id, 'e:' || c.example_credit, 'c:' || c.id::text) AS person
       FROM shares s JOIN clips c ON c.id = s.clip_id
       WHERE (${VISIBLE}) OR s.public_id = $3::uuid
       ORDER BY ${sort === 'rarest' ? 's.rank_x10 DESC NULLS LAST,' : ''} s.live_at DESC NULLS LAST, s.public_id`,
      [asOf, kind, after],
    );
    const ordered = spread(all.filter((row) => row.shown || row.public_id === after));
    const start = after ? ordered.findIndex((row) => row.public_id === after) + 1 : 0;
    if (after && !start) return { items: [], nextCursor: null };
    const ids = ordered.slice(start, start + PAGE).map((row) => row.public_id);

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
    const more = start + PAGE < ordered.length;
    return { items, nextCursor: more ? encodeCursor(ids.at(-1), asOf) : null };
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

export { createFeed, spread, VISIBLE, PAGE, TALLY_AFTER };
