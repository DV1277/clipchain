// One report as anyone with its number sees it. Holds nothing personal.
import Link from 'next/link'
import type { ReportStatus } from '@shared/watch.ts'
import { reasonLabel, STATES, when } from './words'

const ERRORS: Record<string, string> = {
  not_found: 'No report has that ticket number. Check each character.',
  invalid_request: 'That isn’t a ticket number. It looks like CC- followed by 16 letters and numbers.',
  rate_limited: 'Too many checks from this connection. Try again in an hour.',
  unreachable: 'Can’t reach Clipchain. Check your connection.',
}

export function TicketView({ ticket, report, error, now, onRetry }: { ticket: string; report?: ReportStatus | null; error?: string | null; now: number; onRetry?: () => void }) {
  const state = report && report.state !== 'open' ? STATES[report.state] : null
  return (
    <div className="rep__status">
      <p className="rep__number">
        Ticket <code>{ticket}</code>
      </p>
      {error ? (
        <>
          <p role="alert">{ERRORS[error] ?? 'This report didn’t load. Try again.'}</p>
          {!['not_found', 'invalid_request'].includes(error) && (
            <button type="button" className="rep__plain" onClick={onRetry}>
              Try again
            </button>
          )}
        </>
      ) : !report ? (
        <p role="status">Looking it up…</p>
      ) : (
        <>
          <h2 className="r-big">{state ? state.title : 'Waiting for a person'}</h2>
          <p>{state ? state.line : Date.parse(report.dueAt) < now ? `A person has not decided yet. It was due by ${when(report.dueAt)}.` : `A person will review it by ${when(report.dueAt)}.`}</p>
          <dl>
            <div>
              <dt>Reported as</dt>
              <dd>{reasonLabel(report.reason)}</dd>
            </div>
            <div>
              <dt>Received</dt>
              <dd>{when(report.createdAt)}</dd>
            </div>
            <div>
              <dt>{report.decidedAt ? 'Decided' : 'Due by'}</dt>
              <dd>{when(report.decidedAt ?? report.dueAt)}</dd>
            </div>
          </dl>
        </>
      )}
      <p>
        <Link href="/report">Report a clip</Link>
      </p>
    </div>
  )
}
