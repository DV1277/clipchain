// Child-safety reports: what may not be deleted, and the copies kept apart.
//
// While a child-safety report about a clip is open, the clip is held: its owner
// cannot delete it, and retention leaves its files and row alone. Its files are
// also copied under preserved/, where no other path or bucket rule deletes them.
// When an admin closes the report as reported to NCMEC, the files are moved
// there and kept until preserve_until, whatever happens to the account.
import { PRESERVATION_YEARS } from '../../../shared/watch.ts';
import { ApiError } from '../lib/errors.ts';
import { stillKeyFor } from '../clips/keys.ts';
import { record } from './audit.ts';

const KEPT = 'preserved/';

// 18 U.S.C. 2258A(h), as amended by the REPORT Act of 2024: a completed report
// to the CyberTipline is a request to preserve what it is about for one year.
// The period and what is kept were confirmed with the lawyer on 24 Dec 2026.
function preserveUntil(reportedAt: Date): Date {
  const until = new Date(reportedAt);
  until.setUTCFullYear(until.getUTCFullYear() + PRESERVATION_YEARS);
  return until;
}

// SQL: is the clip `clip` held at the time `now`? Both are SQL expressions.
const heldSql = (clip: string, now: string) => `EXISTS (SELECT 1 FROM reports h WHERE h.clip_id = ${clip}
  AND h.reason = 'child_safety' AND (h.state = 'open' OR h.preserve_until > ${now}))`;

async function isHeld(conn, clipId: string, now: Date): Promise<boolean> {
  const { rows: [row] } = await conn.query(`SELECT ${heldSql('$1::uuid', '$2::timestamptz')} AS held`, [clipId, now]);
  return row.held;
}

// Refuses to delete while a child-safety report is open about the clip, or for
// `clipId` null about any clip of the account. The words give nothing away.
// Someone else's clip is not looked at, so it stays "not found".
async function assertDeletable(conn, userId: string, clipId: string | null): Promise<void> {
  const { rows } = await conn.query(
    `SELECT 1 FROM reports r JOIN clips c ON c.id = r.clip_id
     WHERE c.user_id = $1 AND ($2::uuid IS NULL OR c.id = $2::uuid) AND r.reason = 'child_safety' AND r.state = 'open' LIMIT 1`,
    [userId, clipId],
  );
  if (!rows.length) return;
  const what = clipId ? 'This clip' : 'Your account';
  throw new ApiError(409, 'delete_unavailable', `${what} can’t be deleted right now. Please try again in a few days.`);
}

function createPreservation({ db, storage, clock, logger }) {
  // Every name a file of this clip can be stored under.
  async function keysOf(clipId: string): Promise<string[]> {
    const { rows: [clip] } = await db.query('SELECT storage_key, spare_key FROM clips WHERE id = $1', [clipId]);
    const { rows: [share] } = await db.query('SELECT video_key, poster_key FROM shares WHERE clip_id = $1', [clipId]);
    return [clip?.storage_key, clip?.spare_key, stillKeyFor(clipId), share?.video_key, share?.poster_key].filter(Boolean);
  }

  // Copies the files that exist under preserved/. Safe to repeat. Throws when a
  // copy fails, so nothing is recorded or deleted on the strength of it.
  async function save(clipId: string): Promise<void> {
    const copies: string[] = [];
    for (const key of await keysOf(clipId)) {
      if (!await storage.head(key)) continue;
      if (!await storage.head(KEPT + key)) await storage.copy(key, KEPT + key);
      copies.push(KEPT + key);
    }
    await db.query(
      `INSERT INTO preservations (clip_id, files, saved_at) VALUES ($1, $2::text[], $3)
       ON CONFLICT (clip_id) DO UPDATE SET saved_at = excluded.saved_at,
         files = ARRAY(SELECT DISTINCT unnest(preservations.files || excluded.files))`,
      [clipId, copies, clock()],
    );
  }

  // Leaves only the copies under preserved/: nothing the owner, the website or
  // an admin screen can reach. Public copies are the share's to remove.
  async function move(clipId: string): Promise<void> {
    await save(clipId);
    for (const key of await keysOf(clipId)) await storage.delete(key);
    await db.query(
      `UPDATE clips SET storage_deleted_at = COALESCE(storage_deleted_at, $2), still_key = NULL, spare_key = NULL
       WHERE id = $1`,
      [clipId, clock()],
    );
  }

  // Run by the retention job. Retries a copy or a move that failed, and deletes
  // the copies of clips that are held no longer.
  async function run(): Promise<void> {
    const now = clock();
    const attempt = async (clipId: string, work: () => Promise<void>) => {
      try {
        await work();
      } catch (err) {
        logger.error(`[preserve] could not keep or release the files of ${clipId}:`, err.message);
      }
    };

    const { rows: held } = await db.query(
      `SELECT clip_id, COALESCE(bool_or(preserve_until > $1), false) AS reported FROM reports
       WHERE reason = 'child_safety' AND clip_id IS NOT NULL AND (state = 'open' OR preserve_until > $1)
       GROUP BY clip_id`,
      [now],
    );
    for (const { clip_id: id, reported } of held) await attempt(id, () => (reported ? move(id) : save(id)));

    const { rows: over } = await db.query(
      `SELECT p.clip_id, p.files FROM preservations p WHERE NOT ${heldSql('p.clip_id', '$1')}`, [now]);
    for (const { clip_id: id, files } of over) {
      await attempt(id, async () => {
        for (const key of files) await storage.delete(key);
        await db.transaction(async (tx) => {
          // Not when a report arrived meanwhile: the next run copies again.
          const { rows } = await tx.query(
            `DELETE FROM preservations p WHERE p.clip_id = $1 AND NOT ${heldSql('p.clip_id', '$2')} RETURNING p.clip_id`,
            [id, now]);
          if (rows.length) await record(tx, { actor: 'system', action: 'preserved_files_deleted', target: id, at: now });
        });
      });
    }
  }

  return { save, move, run };
}

export { createPreservation, preserveUntil, assertDeletable, isHeld, heldSql, KEPT };
