import { URGENT_REASONS, type ReportReason, type ReportState } from '@shared/watch.ts'

export const REASON_CHOICES: { id: ReportReason; label: string }[] = [
  { id: 'intimate_image', label: 'An intimate image of me or someone else, shared without consent' },
  { id: 'child_safety', label: 'A child may be at risk' },
  { id: 'copyright', label: 'It uses my copyright work' },
  { id: 'privacy', label: 'It invades someone’s privacy' },
  { id: 'violence_danger', label: 'Violence or danger' },
  { id: 'other', label: 'Something else' },
]

export const reasonLabel = (id: ReportReason) => REASON_CHOICES.find((r) => r.id === id)?.label ?? 'Something else'
export const isUrgent = (id: ReportReason) => URGENT_REASONS.includes(id)

export const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })

export const STATES: Record<Exclude<ReportState, 'open'>, { title: string; line: string }> = {
  taken_down: { title: 'Removed', line: 'The clip was taken out of Watch and can’t be shared there again. Its result page is hidden from everyone but its owner.' },
  kept: { title: 'Clip kept', line: 'A person reviewed the report and decided the clip stays.' },
  closed: { title: 'Closed', line: 'A person closed this report without removing the clip.' },
}
