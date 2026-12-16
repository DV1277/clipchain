const { LAMPORTS_PER_SOL } = require('../payout/formula');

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

function clipView(clip, claim, cluster) {
  const lamports = Number(clip.payout_lamports);
  return {
    id: clip.id,
    createdAt: iso(clip.created_at),
    title: clip.title,
    category: clip.category,
    location: clip.location,
    demo: clip.demo,
    status: clip.status,
    stages: { ...initialStages(), ...clip.stages },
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
    claim: claimView(claim, cluster),
    duplicate: clip.duplicate_kind
      ? { kind: clip.duplicate_kind, similarity: round(clip.duplicate_similarity, 3) }
      : null,
    message: clip.message,
  };
}

// The one rule for "may this clip be paid". Duplicates have their own status,
// so they can never be 'scored'.
const isPayable = (clip) => clip.status === 'scored' && !clip.demo
  && Boolean(clip.wallet_address) && Boolean(clip.sha256) && Number(clip.payout_lamports) > 0;

module.exports = { clipView, claimView, isPayable, initialStages, STAGE_NAMES };
