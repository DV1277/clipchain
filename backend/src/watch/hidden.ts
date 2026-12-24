// The result page of a clip (/clip/[id]) is hidden from everyone but its owner
// while an urgent report that hid the clip is open, and for good once an admin
// has taken the clip down, for any reason (reporting it to NCMEC included).
// Keeping or closing the urgent report brings it back.
import { URGENT_REASONS } from '../../../shared/watch.ts';

// watch_blocked_at is set by an admin's take down and nothing else.
async function pageHidden(db, clipId: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM clips c WHERE c.id = $1 AND (c.watch_blocked_at IS NOT NULL OR EXISTS (
       SELECT 1 FROM reports r WHERE r.clip_id = c.id AND r.state = 'open' AND NOT r.after_keep
         AND r.reason = ANY($2::text[])))`,
    [clipId, [...URGENT_REASONS]]);
  return rows.length > 0;
}

export { pageHidden };
