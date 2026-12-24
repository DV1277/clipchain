// Reports: anyone can file one, without an account. Each gets a ticket and a
// time it is due. Contact details and the report's words are never logged.
import { randomBytes } from 'crypto';
import { REPORT_REASONS, URGENT_REASONS } from '../../../shared/watch.ts';
import type { CopyrightClaim, ReportReason, ReportStatus } from '../../../shared/watch.ts';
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

// The notice 17 U.S.C. 512(c)(3)(A) asks for, checked and trimmed. The material
// complained of is the report's own link.
function readCopyright(input): CopyrightClaim {
  const claim = (input && typeof input === 'object' ? input : {}) as Partial<CopyrightClaim>;
  const need = (value: unknown, name: string, max: number) => text(value, name, { max, required: true });
  const fields = {
    work: need(claim.work, 'The work', 2000),
    name: need(claim.name, 'Your name', 200),
    address: need(claim.address, 'Your postal address', 500),
    phone: need(claim.phone, 'Your phone number', 40),
    email: need(claim.email, 'Your email address', 200),
  };
  if (!/^\S+@\S+\.\S+$/.test(fields.email)) throw invalid('Your email address does not look right.');
  if (claim.goodFaith !== true || claim.accurate !== true) throw invalid('Both boxes have to be ticked.');
  return { signature: need(claim.signature, 'Your signature (your full name)', 100), ...fields, goodFaith: true, accurate: true };
}

const reportStatus = (row): ReportStatus => ({
  ticket: row.ticket,
  reason: row.reason,
  // Whether a report went to the authorities is not for the public ticket.
  state: row.state === 'reported' ? 'taken_down' : row.state,
  createdAt: new Date(row.created_at).toISOString(),
  dueAt: new Date(row.due_at).toISOString(),
  decidedAt: row.decided_at ? new Date(row.decided_at).toISOString() : null,
  // Yes or no, and nothing else about the clip.
  matched: row.clip_id !== null,
  hidClip: row.clip_id !== null && URGENT_REASONS.includes(row.reason) && !row.after_keep,
});

// Has a person kept this clip against a report of this reason? Then another one
// does not hide it again. Another reason is something they have not looked for.
// Child safety is the exception: every such report hides, kept before or not.
async function wasKept(conn, clipId: string, reason: ReportReason): Promise<boolean> {
  if (reason === 'child_safety') return false;
  const { rows } = await conn.query(
    `SELECT 1 FROM reports WHERE clip_id = $1 AND reason = $2 AND state = 'kept' LIMIT 1`, [clipId, reason]);
  return rows.length > 0;
}

function createReports({ db, shares, files, preservation, clock, logger }) {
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
    const copyright = reason === 'copyright' ? readCopyright(input.copyright) : null;
    const urgent = URGENT_REASONS.includes(reason);

    const found = await findClip(given);
    const now = clock();
    const ticket = `CC-${randomBytes(8).toString('hex').toUpperCase()}`;
    const { row, hides } = await db.transaction(async (tx) => {
      // Before the insert: its foreign key takes a weaker lock on the clip, and
      // two reports that each then asked for more would deadlock (see lockClip).
      if (urgent && found) await lockClip(tx, found);
      // Read with the lock held, so a decision to keep made meanwhile is seen.
      const afterKeep = urgent && found !== null && await wasKept(tx, found, reason);
      const hides = urgent && found !== null && !afterKeep;
      const { rows } = await tx.query(
        `INSERT INTO reports (ticket, clip_id, url, reason, details, contact, due_at, created_at, after_keep, copyright)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb) RETURNING *`,
        [ticket, found, found ? null : given, reason, details, contact,
          new Date(now.getTime() + (urgent ? URGENT_MS : OTHER_MS)), now, afterKeep, copyright && JSON.stringify(copyright)],
      );
      await record(tx, { actor: 'public', action: 'report_received', target: ticket, at: now, detail: reason });
      // Together with the report, so a crash cannot save one without the other.
      if (hides) await shares.hide(tx, found, `report:${ticket}`);
      return { row: rows[0], hides };
    });
    if (hides) await files.removePublic(found);
    // A copy now, so nothing that deletes files meanwhile can lose them. The
    // report stands if it fails: retention tries again.
    if (reason === 'child_safety' && found) {
      try {
        await preservation.save(found);
      } catch (err) {
        logger.error(`[preserve] could not copy the files of ${found}:`, err.message);
      }
    }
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
