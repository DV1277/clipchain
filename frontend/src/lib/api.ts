// Client for the Clipchain HTTP API.

function apiBase(): string {
  const raw = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api').replace(/\/+$/, '')
  // Accept the bare server address too. It is an easy mistake in a deploy form.
  return raw.endsWith('/api') ? raw : `${raw}/api`
}
const API_BASE = apiBase()

export type FrequencyClass = 'common' | 'uncommon' | 'rare' | 'extreme' | 'once_in_a_lifetime'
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
  duplicate: { kind: 'exact' | 'near'; similarity: number } | null
  message: string | null
}

export interface UploadTarget {
  clipId: string
  upload: { url: string; method: 'PUT'; headers: Record<string, string> }
}

export interface Feedback {
  clipId: string
  scoreFeltRight: 'yes' | 'no' | 'unsure'
  reasonClear: 'yes' | 'partly' | 'no'
  comment: string
}

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    })
  } catch {
    throw new ApiError(
      'unreachable',
      'The Clipchain server did not answer. Check your connection and try again.',
      0
    )
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    throw new ApiError(
      data?.error?.code ?? 'unknown',
      data?.error?.message ?? 'The server had a problem. Try again in a minute.',
      response.status
    )
  }
  return data as T
}

const clipPath = (id: string) => `/clips/${encodeURIComponent(id)}`

export const getConfig = () => request<ApiConfig>('/config')
export const getStats = () => request<Stats>('/stats')
export const getClip = (id: string) => request<Clip>(clipPath(id))

export const createUpload = (contentType: string, size: number) =>
  request<UploadTarget>('/uploads', { contentType, size })

export const processClip = (
  id: string,
  details: {
    title: string
    category: string
    location: string
    walletAddress: string | null
    rightsConfirmed: true
  }
) => request<Clip>(`${clipPath(id)}/process`, details)

export const getChallenge = (clipId: string, walletAddress: string) =>
  request<{ nonce: string; message: string; expiresAt: string }>('/claims/challenge', {
    clipId,
    walletAddress,
  })

export const postClaim = (body: {
  clipId: string
  walletAddress: string
  nonce: string
  signature: string
}) => request<{ claim: Claim }>('/claims', body)

export const postFeedback = (body: Feedback) => request<{ ok: true }>('/feedback', body)

// fetch() cannot report upload progress, so this one call uses XMLHttpRequest.
export function putFile(
  target: UploadTarget['upload'],
  file: File,
  onProgress: (fraction: number) => void,
  signal: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    const fail = (message: string, status = 0) => reject(new ApiError('upload_failed', message, status))
    if (signal.aborted) return fail('Upload cancelled.')
    const xhr = new XMLHttpRequest()
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve()
      else fail('Storage refused the upload. Try again.', xhr.status)
    }
    xhr.onerror = () => fail('The connection dropped during the upload. Try again.')
    xhr.onabort = () => fail('Upload cancelled.')
    signal.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.open(target.method, target.url)
    for (const [name, value] of Object.entries(target.headers ?? {})) {
      // Browsers set these two themselves and reject any attempt to override them.
      if (!/^(host|content-length)$/i.test(name)) xhr.setRequestHeader(name, value)
    }
    xhr.send(file)
  })
}
