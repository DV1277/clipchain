'use client'
import { useCallback, useEffect, useState } from 'react'
import type { ReportStatus } from '@shared/watch.ts'
import { ApiError, request } from '@/score/api'
import { TicketView } from './TicketView'

export function TicketStatus({ ticket }: { ticket: string }) {
  const [answer, setAnswer] = useState<{ report?: ReportStatus; error?: string; at: number }>({ at: 0 })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const stop = new AbortController()
    request<ReportStatus>(`/reports/${encodeURIComponent(ticket)}`, undefined, stop.signal).then(
      (report) => setAnswer({ report, at: Date.now() }),
      (err) => !stop.signal.aborted && setAnswer({ error: err instanceof ApiError ? err.code : 'unknown', at: Date.now() }),
    )
    return () => stop.abort()
  }, [ticket, attempt])

  const retry = useCallback(() => {
    setAnswer({ at: 0 })
    setAttempt((n) => n + 1)
  }, [])

  return <TicketView ticket={ticket} report={answer.report} error={answer.error} now={answer.at} onRetry={retry} />
}
