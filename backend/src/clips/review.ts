import { lock } from '../db/index.ts';
import { ApiError } from '../lib/errors.ts';
import { clipId, invalid, text } from '../lib/validate.ts';
import { payoutFor } from './bounty.ts';
import { findDuplicate, findSameSource } from './duplicates.ts';
import { record } from '../watch/audit.ts';
import { queueNotification } from '../notify/outbox.ts';

// Decisions a person makes about clips the models could not settle. Nothing
// here sends money: an approved clip is claimed by its owner like any other.
function createReview({ db, storage, config, matcher, clock = () => new Date() }) {
  async function list() {
    const { rows } = await db.query(
      `SELECT * FROM clips WHERE status = 'needs_review' AND NOT demo ORDER BY created_at`,
    );
    return rows;
  }

  async function show(id) {
    const { rows } = await db.query('SELECT * FROM clips WHERE id = $1', [clipId(id)]);
    if (!rows[0]) throw new ApiError(404, 'not_found', 'There is no clip with that id.');
    const clip = rows[0];
    return { clip, video: clip.storage_deleted_at ? null : await storage.presignGet(clip.storage_key) };
  }

  // Runs a decision on an open clip. The lock is the one the pipeline takes to
  // save results, so no copy of the clip can get a verdict at the same moment.
  // `actor` is who decided, for the audit log: an admin's user id, or 'cli'.
  const decide = (id, actor, action, decision) => db.transaction(async (tx) => {
    await lock(tx, 'results');
    const { rows } = await tx.query('SELECT * FROM clips WHERE id = $1 FOR UPDATE', [clipId(id)]);
    const clip = rows[0];
    if (!clip) throw new ApiError(404, 'not_found', 'There is no clip with that id.');
    if (clip.demo) throw new ApiError(409, 'demo_clip', 'This is a demo clip. Demo clips are never paid, so they are not reviewed.');
    if (clip.status !== 'needs_review') throw new ApiError(409, 'not_in_review', `This clip is not waiting for review. Its status is "${clip.status}".`);
    const saved = await decision(tx, clip);
    await record(tx, {
      actor, action, target: clip.id, at: clock(),
      detail: saved.status === 'scored' ? `score ${(saved.score_x10 / 10).toFixed(1)}` : saved.message,
    });
    await queueNotification(tx, clip.id, 'decided', clock());
    return saved;
  });

  // The public receipt has to say that a person made this decision.
  function reviewedReceipt(clip, decision, scoreX10, sentence) {
    const receipt = clip.receipt || {};
    return {
      ...receipt,
      steps: [...(receipt.steps || []), { label: 'Human review', value: sentence }],
      scoreX10,
      score: scoreX10 === null ? null : scoreX10 / 10,
      review: { decision, scoreX10, reviewedAt: clock().toISOString() },
    };
  }

  async function save(tx, clip, { status, scoreX10, receipt, payout, message }) {
    const { rows } = await tx.query(
      `UPDATE clips SET status = $2, score_x10 = $3, receipt = $4::jsonb, payout_lamports = $5, payout_reason = $6, message = $7
       WHERE id = $1 RETURNING *`,
      [clip.id, status, scoreX10, JSON.stringify(receipt), payout.lamports, payout.reason, message],
    );
    return rows[0];
  }

  async function approve(id, score, actor = 'cli') {
    const scoreX10 = parseScore(score);
    return decide(id, actor, 'held_approved', async (tx, clip) => {
      const print = { clipId: clip.id, sha256: clip.sha256, hashes: clip.frame_hashes || [] };
      // A clip held because one model was missing does not hold its video, so
      // another clip from it may have been scored since.
      const duplicate = await findDuplicate(tx, print, matcher)
        ?? await findSameSource(tx, clip.id, [clip.upload_key, clip.source_key]);
      if (duplicate) {
        throw new ApiError(409, 'duplicate', `This clip matches clip ${duplicate.id} (${duplicate.kind}), which already has a verdict or is waiting for one. Decide on that clip, or reject this one.`);
      }
      return save(tx, clip, {
        status: 'scored',
        scoreX10,
        receipt: reviewedReceipt(clip, 'approved', scoreX10, `A person reviewed this clip and set the score to ${(scoreX10 / 10).toFixed(1)}.`),
        payout: payoutFor({ demo: false, example: clip.is_example, scoreX10 }, config.bounty),
        message: null,
      });
    });
  }

  async function reject(id, reason, actor = 'cli') {
    const message = rejectionMessage(reason);
    return decide(id, actor, 'held_rejected', (tx, clip) => save(tx, clip, {
      status: 'rejected',
      scoreX10: null,
      receipt: reviewedReceipt(clip, 'rejected', null, 'A person reviewed this clip and rejected it.'),
      payout: { lamports: 0, reason: 'A person reviewed this clip and rejected it, so it is not paid.' },
      message,
    }));
  }

  return { list, show, approve, reject };
}

// What the person will see, so the admin screen can show it before deciding.
function rejectionMessage(reason) {
  const why = text(reason, 'The reason', { max: 300, required: true });
  return `A person reviewed this clip and rejected it. Reason: ${why}`;
}

function parseScore(value) {
  if (!/^(10(\.0)?|\d(\.\d)?)$/.test(String(value))) {
    throw invalid('The score must be a number from 0.0 to 10.0 with at most one decimal.');
  }
  return Math.round(Number(value) * 10);
}

export { createReview, rejectionMessage };
