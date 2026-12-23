// Reports: anyone can file one, without an account. Each gets a ticket and a
// time it is due. Contact details and the report's words are never logged.
import { randomBytes } from 'crypto';
import { REPORT_REASONS, URGENT_REASONS } from '../../../shared/watch.ts';
import type { ReportReason, ReportStatus } from '../../../shared/watch.ts';
import { ApiError } from '../lib/errors.ts';
import { invalid, oneOf, text } from '../lib/validate.ts';
import { record } from './audit.ts';
import { lockClip } from './lock.ts';

const HOUR_MS = 60 * 60 * 1000;
const URGENT_MS = 48 * HOUR_MS; // the legal limit for intimate images
const OTHER_MS = 7 * 24 * HOUR_MS;
const UUIDS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const COPY_KEY = /watch\/[0-9a-f-]{36}\.(mp4|jpg)/;
const TICKET = /^CC-[0-9A-F]{16}$/;

const reportStatus = (row): ReportStatus => ({
  ticket: row.ticket,
  reason: row.reason,
  state: row.state,
  createdAt: new Date(row.created_at).toISOString(),
  dueAt: new Date(row.due_at).toISOString(),
  decidedAt: row.decided_at ? new Date(row.decided_at).toISOString() : null,
  // Yes or no, and nothing else about the clip.
  matched: row.clip_id !== null,
});

function createReports({ db, shares, files, clock }) {
  // The clip a watch id, a clip id or a link points to, or null.
  async function findClip(given: string): Promise<string | null> {
    const key = COPY_KEY.exec(given)?.[0];
    if (key) {
      const { rows: [share] } = await db.query('SELECT clip_id FROM shares WHERE video_key = $1 OR poster_key = $1', [key]);
      if (share) return share.clip_id;
    }
    for (const id of (given.toLowerCase().match(UUIDS) ?? []).slice(0, 5)) {
      const { rows: [row] } = await db.query(
        'SELECT clip_id AS id FROM shares WHERE public_id = $1 UNION SELECT id FROM clips WHERE id = $1', [id]);
      if (row) return row.id;
    }
    return null;
  }

  async function file(input): Promise<ReportStatus> {
    const given = text(input.clip, 'clip', { max: 500, required: true });
    const reason = oneOf(input.reason, 'reason', [...REPORT_REASONS]) as ReportReason;
    const details = text(input.details, 'details', { max: 2000, required: true });
    const contact = text(input.contact, 'contact', { max: 200 });
    const urgent = URGENT_REASONS.includes(reason);

    const found = await findClip(given);
    const now = clock();
    const ticket = `CC-${randomBytes(8).toString('hex').toUpperCase()}`;
    const row = await db.transaction(async (tx) => {
      // Before the insert: its foreign key takes a weaker lock on the clip, and
      // two reports that each then asked for more would deadlock (see lockClip).
      if (urgent && found) await lockClip(tx, found);
      const { rows } = await tx.query(
        `INSERT INTO reports (ticket, clip_id, url, reason, details, contact, due_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [ticket, found, found ? null : given, reason, details, contact,
          new Date(now.getTime() + (urgent ? URGENT_MS : OTHER_MS)), now],
      );
      await record(tx, { actor: 'public', action: 'report_received', target: ticket, at: now, detail: reason });
      // Together with the report, so a crash cannot save one without the other.
      if (urgent && found) await shares.hide(tx, found, `report:${ticket}`);
      return rows[0];
    });
    if (urgent && found) await files.removePublic(found);
    return reportStatus(row);
  }

  async function status(ticket: string): Promise<ReportStatus> {
    const given = String(ticket).toUpperCase();
    if (!TICKET.test(given)) throw invalid('That is not a ticket number.');
    const { rows: [row] } = await db.query('SELECT * FROM reports WHERE ticket = $1', [given]);
    if (!row) throw new ApiError(404, 'not_found', 'There is no report with that ticket number.');
    return reportStatus(row);
  }

  return { file, status };
}

export { createReports, reportStatus, TICKET };
