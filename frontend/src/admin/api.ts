// Calls under /api/admin. The contract is shared/watch.ts. Unlike the public
// screens, the server's own message is kept: a duplicate names the other clip.
import type {
  AdminQueues,
  AdminVideoResponse,
  HeldDecision,
  HeldDecisionResponse,
  HeldResponse,
  RejectPreviewResponse,
  ReportDecision,
  ReportStatus,
  ReportsResponse,
  ShareStatus,
  SharingDecision,
  SharingResponse,
} from '@shared/watch.ts'
import { API_BASE, ApiError } from '@/score/api'

export class AdminError extends ApiError {
  constructor(
    code: string,
    status: number,
    readonly detail: string | null = null,
  ) {
    super(code, status)
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE}/admin${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    })
  } catch {
    throw new AdminError('unreachable', 0)
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new AdminError(data?.error?.code ?? 'unknown', response.status, data?.error?.message ?? null)
  return data as T
}

const id = encodeURIComponent

export const getQueues = () => call<AdminQueues>('/queues')
export const getHeld = () => call<HeldResponse>('/held')
export const getSharing = () => call<SharingResponse>('/sharing')
export const getReports = () => call<ReportsResponse>('/reports')
export const getVideo = (clipId: string) => call<AdminVideoResponse>(`/clips/${id(clipId)}/video`)
export const previewReject = (clipId: string, reason: string) =>
  call<RejectPreviewResponse>(`/held/${id(clipId)}/preview`, { reason }).then((r) => r.message)
export const decideHeld = (clipId: string, body: HeldDecision) => call<HeldDecisionResponse>(`/held/${id(clipId)}`, body)
export const decideSharing = (clipId: string, body: SharingDecision) => call<ShareStatus>(`/sharing/${id(clipId)}`, body)
export const decideReport = (ticket: string, body: ReportDecision) => call<ReportStatus>(`/reports/${id(ticket)}`, body)
