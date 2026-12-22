// Client for the Clipchain HTTP API.

function apiBase(): string {
  const raw = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api').replace(/\/+$/, '')
  // Accept the bare server address too. It is an easy mistake in a deploy form.
  return raw.endsWith('/api') ? raw : `${raw}/api`
}
const API_BASE = apiBase()

export type {
  FrequencyClass,
  StageState,
  StageName,
  ClipStatus,
  ApiConfig,
  Stats,
  ModelReading,
  Receipt,
  Claim,
  Clip,
} from '@shared/api.ts'
import type { ApiConfig, Claim, Clip, Stats } from '@shared/api.ts'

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
  file: Blob,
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
