import type { ChewStage, FlowClip } from '../../../shared/flow.ts';
import { LAMPORTS_PER_SOL } from '../payout/formula.ts';

const STAGE_NAMES = ['storage', 'fingerprint', 'twelvelabs', 'gemini', 'scoring'];
const initialStages = () => Object.fromEntries(STAGE_NAMES.map((name) => [name, 'pending']));

const iso = (value) => (value ? new Date(value).toISOString() : null);
const round = (value, places) => Number(Number(value).toFixed(places));

function claimView(claim, cluster) {
  if (!claim) return null;
  // Localnet transactions are not on the public Explorer, so no link is given.
  const explorerUrl = claim.signature && cluster === 'devnet'
    ? `https://explorer.solana.com/tx/${claim.signature}?cluster=devnet`
    : null;
  return {
    status: claim.status,
    signature: claim.signature,
    explorerUrl,
    walletAddress: claim.wallet_address,
    lamports: claim.lamports,
    sol: claim.lamports / LAMPORTS_PER_SOL,
    confirmedAt: iso(claim.confirmed_at),
  };
}

const isOwner = (clip, userId) => Boolean(userId) && userId === clip.user_id;
// A clip with no owner yet is open to whoever holds its id, which only the
// uploader does until it is submitted.
const ownedByAnother = (clip, userId) => Boolean(clip.user_id) && clip.user_id !== userId;

// The line under the clip while it is processed (see shared/flow.ts). The
// fingerprint is taken while the models work, so it wins while it runs.
function chewStage(clip): ChewStage | null {
  if (clip.status !== 'processing') return null;
  const { fingerprint } = { ...initialStages(), ...clip.stages };
  if (fingerprint === 'running') return 'hunting_copies';
  return fingerprint === 'pending' ? 'reading_frames' : 'weighing_odds';
}

// stillUrl must already be for the owner only; presentClip sees to that.
function clipView(clip, claim, cluster, { userId = null, stillUrl = null } = {}): FlowClip {
  const lamports = Number(clip.payout_lamports);
  const owner = isOwner(clip, userId);
  const paid = claimView(claim, cluster);
  return {
    id: clip.id,
    createdAt: iso(clip.created_at),
    title: clip.title,
    // Titles from before the model named clips were all typed by their owners.
    titleSource: clip.title ? clip.title_source ?? 'owner' : null,
    category: clip.category,
    location: clip.location,
    demo: clip.demo,
    status: clip.status,
    isOwner: owner,
    stages: { ...initialStages(), ...clip.stages } as FlowClip['stages'],
    chewStage: chewStage(clip),
    trim: clip.trim_start === null || clip.trim_end === null
      ? null
      : { start: round(clip.trim_start, 3), end: round(clip.trim_end, 3) },
    stillUrl: owner ? stillUrl : null,
    durationSeconds: clip.duration_seconds === null ? null : round(clip.duration_seconds, 2),
    sha256: clip.sha256,
    score: clip.score_x10 === null ? null : clip.score_x10 / 10,
    receipt: clip.receipt,
    payout: {
      eligible: isPayable(clip),
      lamports,
      sol: lamports / LAMPORTS_PER_SOL,
      reason: clip.payout_reason,
    },
    claim: paid && { ...paid, walletAddress: owner ? paid.walletAddress : null },
    duplicate: clip.duplicate_kind
      ? { kind: clip.duplicate_kind, similarity: round(clip.duplicate_similarity, 3) }
      : null,
    message: clip.message,
  };
}

// What a route sends for a clip: the view for whoever is asking, with a link to
// the still frame if that is the owner.
async function presentClip(clip, claim, { config, storage, userId = null }): Promise<FlowClip> {
  let stillUrl = null;
  if (isOwner(clip, userId) && clip.still_key) {
    const link = await storage.presignGet(clip.still_key);
    // Local disk has no links of its own, so the API serves the file.
    stillUrl = link.url ?? `${config.publicApiUrl}/api/clips/${clip.id}/still`;
  }
  return clipView(clip, claim, config.solana.cluster, { userId, stillUrl });
}

// The one rule for "may this clip be paid". Duplicates have their own status,
// so they can never be 'scored'. The wallet is chosen when the bounty is
// claimed, so it is not part of this rule; demo clips (the old site's "try
// without a wallet") are never paid, and neither is one taken down after a
// report.
const isPayable = (clip) => clip.status === 'scored' && !clip.demo && !clip.watch_blocked_at
  && Boolean(clip.sha256) && Number(clip.payout_lamports) > 0;

export { clipView, presentClip, claimView, isOwner, ownedByAnother, isPayable, chewStage, initialStages, STAGE_NAMES };
