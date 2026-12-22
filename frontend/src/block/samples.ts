// Made-up clips, one for every way a clip can end. The lab draws them, and the
// development mock answers with them. Nothing here is a real result.
import type { ModelReading, Receipt } from '@shared/api.ts'
import type { FlowClip } from '@shared/flow.ts'
import type { FrequencyClass } from '@shared/rarity.ts'

export const SAMPLE_NAMES = [
  'scored-rare',
  'scored-common',
  'review-conflict',
  'review-single',
  'rejected',
  'duplicate',
  'duplicate-source',
  'unscorable',
  'error',
  'awaiting-upload',
  'scored-uncommon',
  'scored-extreme',
  'scored-once',
  'scored-paid',
  'processing',
] as const
export type SampleName = (typeof SAMPLE_NAMES)[number]

const HASH = '9f3a7c1e5b2d8046a1c4e7f902b6d3851fa0c9b47e2d6a53c8071be94d5f2a6c'

const reading = (provider: ModelReading['provider'], eventType: string, frequencyClass: FrequencyClass): ModelReading => ({
  provider,
  model: provider === 'gemini' ? 'gemini-3.5-flash-lite' : 'pegasus1.5',
  eventType,
  category: 'Other',
  frequencyClass,
  confidence: provider === 'gemini' ? 0.91 : 0.84,
  authenticity: 'original',
  description:
    provider === 'gemini'
      ? 'A booster falls upright through low cloud, relights its engine and settles on a landing pad. Dust rolls outward as the legs touch.'
      : 'A tall rocket stage descends vertically with a bright exhaust plume and lands on a concrete pad near the coast.',
  evidence: ['Engine relight just above the pad', 'Landing legs open before touchdown', 'Smoke and dust spreading from the pad'],
})

function receipt(a: FrequencyClass, b: FrequencyClass | null, agreement: Receipt['agreement'], score: number | null, event: string): Receipt {
  const models = [reading('gemini', event, a), ...(b ? [reading('twelvelabs', event, b)] : [])]
  return {
    scoringVersion: '2.0',
    models,
    agreement,
    category: 'Other',
    baseline: {
      category: 'Other',
      commonExample: 'everyday life, people talking, traffic, or scenery',
      rareExample: 'a building demolition, or a narrow escape from serious danger',
      note: '',
    },
    steps: [
      { label: 'Gemini said', value: `${event}: ${a.replaceAll('_', ' ')}, 91% sure, 3 observations` },
      ...(b ? [{ label: 'TwelveLabs said', value: `${event}: ${b.replaceAll('_', ' ')}, 84% sure, 3 observations` }] : []),
      {
        label: 'Agreement',
        value: !b
          ? 'TwelveLabs did not give an answer, so nothing confirms what Gemini said.'
          : agreement === 'conflict'
            ? 'The models disagree by more than one class. No score is calculated from answers this far apart.'
            : 'Both models chose the same class.',
      },
      { label: 'Authenticity', value: b ? 'Both models think this is original camera footage.' : 'Gemini thinks this is original camera footage.' },
      ...(score === null ? [{ label: 'Result', value: 'No score.' }] : [{ label: 'Final score', value: score.toFixed(1) }]),
    ],
    scoreX10: score === null ? null : Math.round(score * 10),
    score,
    review: null,
  }
}

const bounty = (score: number) => {
  const lamports = score >= 6 ? Math.min(Math.round(score * 10) ** 2 * 10_000, 100_000_000) : 0
  return { eligible: lamports > 0, lamports, sol: lamports / 1e9, reason: lamports ? null : 'Bounties start at 6.0.' }
}

const STAGES_DONE = { storage: 'done', fingerprint: 'done', twelvelabs: 'done', gemini: 'done', scoring: 'done' } as const

function base(clipId: string, title: string | null, stillUrl: string | null): FlowClip {
  return {
    id: clipId,
    createdAt: '2026-12-22T17:04:00.000Z',
    title,
    titleSource: title ? 'model' : null,
    category: title ? 'Other' : null,
    location: null,
    demo: false,
    status: 'scored',
    stages: { ...STAGES_DONE },
    durationSeconds: 14.2,
    sha256: HASH,
    score: null,
    receipt: null,
    payout: null,
    claim: null,
    duplicate: null,
    message: null,
    isOwner: true,
    chewStage: null,
    trim: null,
    stillUrl,
  }
}

function scored(clipId: string, event: string, score: number, a: FrequencyClass, b: FrequencyClass, still: string): FlowClip {
  return {
    ...base(clipId, event, still),
    score,
    receipt: receipt(a, b, a === b ? 'exact' : 'adjacent', score, event),
    payout: bounty(score),
  }
}

export function sampleClip(name: SampleName, clipId = `mock-${name}`): FlowClip {
  const rocket = '/examples/rocket-landing.jpg'
  switch (name) {
    case 'scored-rare':
      return scored(clipId, 'A rocket landing on its tail', 8, 'rare', 'rare', rocket)
    case 'scored-common':
      return scored(clipId, 'A stream running over rocks', 1.4, 'common', 'common', '/examples/stream-wide.jpg')
    case 'scored-uncommon':
      return scored(clipId, 'A rocket leaving the pad', 6.4, 'uncommon', 'uncommon', '/examples/rocket-launch.jpg')
    case 'scored-extreme':
      return scored(clipId, 'A volcano blowing its top', 9.1, 'extreme', 'extreme', '/examples/volcano.jpg')
    case 'scored-once':
      return scored(clipId, 'A man walking on the Moon', 10, 'once_in_a_lifetime', 'once_in_a_lifetime', '/examples/moonwalk.jpg')
    case 'scored-paid':
      return {
        ...scored(clipId, 'A total eclipse of the Sun', 8.1, 'rare', 'rare', '/examples/eclipse.jpg'),
        claim: {
          status: 'confirmed',
          signature: 'mockSignature5h2kQeYw1n8vXr3cT7pLb4dJ9aZ6mF0gUsE',
          explorerUrl: 'https://explorer.solana.com/?cluster=devnet',
          walletAddress: null,
          lamports: 65_610_000,
          sol: 0.06561,
          confirmedAt: '2026-12-22T17:09:00.000Z',
        },
      }
    case 'review-conflict':
      return {
        ...base(clipId, 'A rocket landing on its tail', rocket),
        status: 'needs_review',
        receipt: receipt('common', 'extreme', 'conflict', null, 'A rocket landing on its tail'),
        message: 'A person needs to review this clip because the two AI models disagree about how rare it is.',
      }
    case 'review-single':
      return {
        ...base(clipId, 'A rocket landing on its tail', rocket),
        status: 'needs_review',
        receipt: receipt('rare', null, 'single', null, 'A rocket landing on its tail'),
      }
    case 'rejected':
      return {
        ...base(clipId, 'A rocket leaving the pad', '/examples/rocket-launch.jpg'),
        status: 'rejected',
        message: 'A person reviewed this clip and rejected it. Reason: It was filmed off a television screen.',
      }
    case 'duplicate':
      return { ...base(clipId, null, rocket), status: 'duplicate', duplicate: { kind: 'near', similarity: 0.93 } }
    case 'duplicate-source':
      // shared/api.ts does not list the 'source' kind yet.
      return { ...base(clipId, null, rocket), status: 'duplicate', duplicate: { kind: 'source' as 'near', similarity: 1 } }
    case 'unscorable':
      return {
        ...base(clipId, null, null),
        status: 'unscorable',
        message: 'Neither judge could make out what happens in this clip.',
      }
    case 'error':
      return { ...base(clipId, null, null), status: 'error', sha256: null }
    case 'awaiting-upload':
      return {
        ...base(clipId, null, null),
        status: 'awaiting_upload',
        sha256: null,
        durationSeconds: null,
        stages: { storage: 'pending', fingerprint: 'pending', twelvelabs: 'pending', gemini: 'pending', scoring: 'pending' },
      }
    case 'processing':
      return {
        ...base(clipId, null, rocket),
        status: 'processing',
        chewStage: 'hunting_copies',
        stages: { storage: 'done', fingerprint: 'running', twelvelabs: 'pending', gemini: 'pending', scoring: 'pending' },
      }
  }
}
