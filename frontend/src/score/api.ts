// Client for the scoring flow. The contract is shared/flow.ts.
import type { ApiConfig } from '@shared/api.ts'
import type {
  FlowClip,
  ScoreRequest,
  UploadComplete,
  UploadPartsResponse,
  UploadProgress,
  UploadSession,
  UploadStartRequest,
} from '@shared/flow.ts'

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL || '/api').replace(/\/+$/, '')

/** The website owns the wording (errors.ts), so only the code and status travel. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code)
    this.name = 'ApiError'
  }
}

export async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  // Written out in full so that production builds drop the mock altogether.
  if (process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_API_MOCK === '1') {
    const { mockRequest } = await import('./mock')
    return (await mockRequest(path, body)) as T
  }
  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal,
    })
  } catch (err) {
    if (signal?.aborted) throw err
    throw new ApiError('unreachable', 0)
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new ApiError(data?.error?.code ?? 'unknown', response.status)
  return data as T
}

const id = encodeURIComponent

export const getConfig = () => request<ApiConfig>('/config')
export const getClip = (clipId: string) => request<FlowClip>(`/clips/${id(clipId)}`)
export const startUpload = (body: UploadStartRequest, signal?: AbortSignal) => request<UploadSession>('/uploads', body, signal)
export const getUpload = (clipId: string, signal?: AbortSignal) => request<UploadProgress>(`/uploads/${id(clipId)}`, undefined, signal)
export const getPartLinks = (clipId: string, partNumbers: number[], signal?: AbortSignal) =>
  request<UploadPartsResponse>(`/uploads/${id(clipId)}/parts`, { partNumbers }, signal)
export const completeUpload = (clipId: string, signal?: AbortSignal) =>
  request<UploadComplete>(`/uploads/${id(clipId)}/complete`, {}, signal)
export const scoreClip = (clipId: string, body: ScoreRequest, signal?: AbortSignal) =>
  request<FlowClip>(`/clips/${id(clipId)}/score`, body, signal)

export const sendFeedback = (body: {
  clipId: string
  scoreFeltRight: 'too_low' | 'about_right' | 'too_high'
}) => request<{ ok: true }>('/feedback', body)

/**
 * One part, straight to storage with no extra headers. XMLHttpRequest, because
 * fetch() cannot report how much has been sent.
 */
export async function putPart(url: string, part: Blob, onSent: (bytes: number) => void, signal: AbortSignal): Promise<void> {
  if (process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_API_MOCK === '1') {
    const { mockPut } = await import('./mock')
    return mockPut(url, part, onSent, signal)
  }
  await new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new ApiError('cancelled', 0))
    const xhr = new XMLHttpRequest()
    const abort = () => xhr.abort()
    const fail = (code: string, status = 0) => reject(new ApiError(code, status))
    xhr.upload.onprogress = (e) => onSent(e.loaded)
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : fail('upload_failed', xhr.status))
    xhr.onerror = () => fail('upload_failed')
    xhr.onabort = () => fail('cancelled')
    // A connection that stalls for two minutes is retried like a dropped one.
    xhr.timeout = 120_000
    xhr.ontimeout = () => fail('upload_failed')
    xhr.onloadend = () => signal.removeEventListener('abort', abort)
    signal.addEventListener('abort', abort, { once: true })
    xhr.open('PUT', url)
    // slice() leaves the type empty, so the browser adds no Content-Type.
    xhr.send(part)
  })
}
