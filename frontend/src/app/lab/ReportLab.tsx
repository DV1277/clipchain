'use client'
// The report form and the ticket page in every state. Nothing here is sent.
import '@/site/site.css'
import '@/report/report.css'
import type { ReportReason, ReportState, ReportStatus } from '@shared/watch.ts'
import { ReportForm, type FormStart } from '@/report/ReportForm'
import { TicketView } from '@/report/TicketView'
import { Glitch } from '@/ui/Glitch'

const TICKET = 'CC-00000000000000A1'
const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()
const status = (state: ReportState, reason: ReportReason = 'intimate_image', due = 40): ReportStatus => ({
  ticket: TICKET,
  reason,
  matched: true,
  hidClip: reason === 'intimate_image' || reason === 'child_safety',
  state,
  createdAt: at(due - 48),
  dueAt: at(due),
  decidedAt: state === 'open' ? null : at(-1),
})

const FORMS: { label: string; prefill?: string; start?: FormStart }[] = [
  { label: 'empty' },
  { label: 'child may be at risk, clip filled in', prefill: '00000000-0000-4000-8000-000000000004', start: { reason: 'child_safety' } },
  { label: 'sent with nothing filled in', start: { errors: { reason: 'Choose what is wrong.', clip: 'Paste a link to the clip.', details: 'Tell us what is wrong.' } } },
  { label: 'sending', start: { reason: 'copyright', clip: 'https://example.com/clip', details: 'This is my footage.', busy: true } },
  { label: 'could not send', start: { reason: 'other', clip: 'https://example.com/clip', details: 'Something is wrong.', failure: 'unreachable' } },
  { label: 'received', start: { sent: status('open', 'intimate_image', 48) } },
]

const TICKETS: { label: string; report?: ReportStatus; error?: string }[] = [
  { label: 'loading' },
  { label: 'waiting', report: status('open') },
  { label: 'overdue', report: status('open', 'intimate_image', -3) },
  { label: 'removed', report: status('taken_down') },
  { label: 'kept', report: status('kept', 'privacy') },
  { label: 'closed', report: status('closed', 'other') },
  { label: 'no such ticket', error: 'not_found' },
  { label: 'no connection', error: 'unreachable' },
]

const never = () => new Promise<ReportStatus>(() => {})

export default function ReportLab() {
  return (
    <section className="vlab rep">
      <Glitch text="Report" />
      <div className="lab-grid">
        {FORMS.map((f) => (
          <div className="lab-card" key={f.label}>
            <h3>{f.label}</h3>
            <ReportForm prefill={f.prefill} start={f.start} submit={never} />
          </div>
        ))}
        {TICKETS.map((t) => (
          <div className="lab-card" key={t.label}>
            <h3>Ticket: {t.label}</h3>
            <TicketView ticket={TICKET} report={t.report} error={t.error} now={Date.now()} />
          </div>
        ))}
      </div>
    </section>
  )
}
