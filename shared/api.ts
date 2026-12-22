// The shapes the API sends. The server builds them in backend/src/clips/view.ts
// and backend/src/routes/meta.ts; the website reads them in frontend/src/lib/api.ts.
import type { FrequencyClass } from './rarity.ts'

export type { FrequencyClass }
export type StageState = 'pending' | 'running' | 'done' | 'error' | 'skipped'
export type StageName = 'storage' | 'fingerprint' | 'twelvelabs' | 'gemini' | 'scoring'
export type ClipStatus =
  | 'awaiting_upload'
  | 'processing'
  | 'scored'
  | 'needs_review'
  | 'rejected'
  | 'duplicate'
  | 'unscorable'
  | 'error'

export interface ApiConfig {
  cluster: string
  payoutMode: string
  programId: string | null
  payoutAddress: string | null
  minScore: number
  coefficientSol: number
  maxPayoutSol: number
  maxClipSeconds: number
  maxClipBytes: number
  retentionDays: number
  categories: string[]
}

export interface Stats {
  clipsScored: number
  payoutsConfirmed: number
  solPaid: number
  wallets: number
}

export interface ModelReading {
  provider: 'gemini' | 'twelvelabs'
  model: string
  eventType: string
  category: string
  frequencyClass: FrequencyClass
  confidence: number
  authenticity: string
  description: string
  evidence: string[]
}

export interface Receipt {
  scoringVersion: string
  models: ModelReading[]
  agreement: 'exact' | 'adjacent' | 'conflict' | 'single'
  category: string
  baseline: { category: string; commonExample: string; rareExample: string; note: string } | null
  steps: { label: string; value: string | number }[]
  scoreX10: number | null
  score: number | null
  /** Present when a person, not the models, settled the result. */
  review?: { decision: string; scoreX10: number | null; reviewedAt: string } | null
}

export interface Claim {
  status: 'pending' | 'confirmed' | 'failed'
  signature: string | null
  explorerUrl: string | null
  walletAddress: string
  lamports: number
  sol: number
  confirmedAt: string | null
}

export interface Clip {
  id: string
  createdAt: string
  title: string | null
  category: string | null
  location: string | null
  demo: boolean
  status: ClipStatus
  stages: Record<StageName, StageState>
  durationSeconds: number | null
  sha256: string | null
  score: number | null
  receipt: Receipt | null
  payout: { eligible: boolean; lamports: number; sol: number; reason: string | null } | null
  claim: Claim | null
  duplicate: { kind: 'exact' | 'near' | 'source'; similarity: number } | null
  message: string | null
}
