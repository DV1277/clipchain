'use client'
// Reporting a clip. No account needed. What is typed stays put if sending fails.
import { WarningCircle } from '@phosphor-icons/react'
import Link from 'next/link'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { ReportReason, ReportRequest, ReportStatus } from '@shared/watch.ts'
import { ApiError, request } from '@/score/api'
import { TextField } from '@/ui/TextField'
import { ChildHelp } from './ChildHelp'
import { claimErrors, claimOf, CopyrightFields, EMPTY_CLAIM, type ClaimDraft, type ClaimField } from './CopyrightFields'
import { isUrgent, REASON_CHOICES, when } from './words'

const FAILURES: Record<string, string> = {
  rate_limited: 'Too many reports from this connection. Wait an hour, then send it again. What you typed is still here.',
  unreachable: 'Can’t reach Clipchain. Check your connection and send it again. What you typed is still here.',
}
const FAILED = 'The report didn’t send. Try again. What you typed is still here.'

type Field = 'reason' | 'clip' | 'details' | ClaimField
/** In the order they appear, so the first one missing gets the focus. */
const ORDER: Field[] = ['reason', 'clip', 'details', 'work', 'name', 'address', 'phone', 'email', 'goodFaith', 'accurate', 'signature']

export interface FormStart {
  reason?: ReportReason
  clip?: string
  details?: string
  errors?: Partial<Record<Field, string>>
  failure?: string
  busy?: boolean
  sent?: ReportStatus
}

const send = (body: ReportRequest) => request<ReportStatus>('/reports', body)

export function ReportForm({ prefill = '', start = {}, submit = send }: { prefill?: string; start?: FormStart; submit?: typeof send }) {
  const [reason, setReason] = useState<ReportReason | null>(start.reason ?? null)
  const [clip, setClip] = useState(start.clip ?? prefill)
  const [details, setDetails] = useState(start.details ?? '')
  const [contact, setContact] = useState('')
  const [claim, setClaim] = useState<ClaimDraft>(EMPTY_CLAIM)
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>(start.errors ?? {})
  const [failure, setFailure] = useState(start.failure ? (FAILURES[start.failure] ?? FAILED) : null)
  const [busy, setBusy] = useState(start.busy ?? false)
  const [sent, setSent] = useState<ReportStatus | null>(start.sent ?? null)
  const form = useRef<HTMLFormElement>(null)
  const id = useId()

  const again = () => {
    setSent(null)
    setReason(null)
    setClip('')
    setDetails('')
    setContact('')
    setClaim(EMPTY_CLAIM)
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const missing: Partial<Record<Field, string>> = {
      ...(!reason && { reason: 'Choose what is wrong.' }),
      ...(!clip.trim() && { clip: 'Paste a link to the clip.' }),
      ...(!details.trim() && { details: 'Tell us what is wrong.' }),
      ...(reason === 'copyright' && claimErrors(claim)),
    }
    setErrors(missing)
    setFailure(null)
    const first = ORDER.find((f) => missing[f])
    if (first) return form.current?.querySelector<HTMLElement>(`[data-field="${first}"] :is(input, textarea, button)`)?.focus()
    setBusy(true)
    try {
      setSent(
        await submit({
          clip: clip.trim(),
          reason: reason!,
          details: details.trim(),
          // A copyright report carries its contact details in the claim.
          ...(reason === 'copyright' ? { copyright: claimOf(claim) } : { contact: contact.trim() || null }),
        }),
      )
    } catch (err) {
      setFailure((err instanceof ApiError && FAILURES[err.code]) || FAILED)
    } finally {
      setBusy(false)
    }
  }

  if (sent) return <Sent report={sent} onAgain={again} focus={!start.sent} />

  return (
    <form ref={form} className="rep__form" onSubmit={onSubmit} noValidate>
      <div>
        <fieldset className="rep__reasons" data-field="reason" aria-describedby={errors.reason ? `${id}reason-error` : undefined}>
          <legend>What is wrong?</legend>
          {REASON_CHOICES.map((r) => (
            <label key={r.id}>
              <input type="radio" name="reason" value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} />
              <span>{r.label}</span>
            </label>
          ))}
          {errors.reason && (
            <p id={`${id}reason-error`} className="r-field__error">
              <WarningCircle size={18} weight="bold" aria-hidden />
              {errors.reason}
            </p>
          )}
        </fieldset>

        <div aria-live="polite" className="rep__notes">
          {reason && isUrgent(reason) && (
            <p className="s-callout">
              When you send this, a clip your link matches is hidden at once, from Watch and from its result page.
              {reason === 'intimate_image' && ' If a person has already checked that clip for the same reason and kept it, it stays up while they check again.'} A person reviews it within 48 hours.
            </p>
          )}
          {reason === 'child_safety' && <ChildHelp />}
        </div>
      </div>

      <div data-field="clip">
        <TextField
          label="Link to the clip"
          value={clip}
          onChange={setClip}
          maxLength={500}
          error={errors.clip}
          hint={prefill && clip === prefill ? 'Filled in from the clip you were on.' : 'Paste the address of the clip’s page or video, or its ID.'}
        />
      </div>

      <div className="r-field" data-field="details">
        <label className="r-field__label" htmlFor={`${id}details`}>
          What should we know?
        </label>
        <textarea
          id={`${id}details`}
          className="r-field__control"
          rows={6}
          maxLength={2000}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          aria-invalid={Boolean(errors.details) || undefined}
          data-invalid={errors.details ? '' : undefined}
          aria-describedby={errors.details ? `${id}hint ${id}error` : `${id}hint`}
        />
        <p id={`${id}hint`} className="r-field__hint">
          Say what is wrong, and where in the video if that helps. Don’t paste the image itself.
          {details.length > 1600 && ` ${2000 - details.length} characters left.`}
        </p>
        {errors.details && (
          <p id={`${id}error`} className="r-field__error">
            <WarningCircle size={18} weight="bold" aria-hidden />
            {errors.details}
          </p>
        )}
      </div>

      {reason === 'copyright' ? (
        <CopyrightFields claim={claim} onChange={setClaim} errors={errors} />
      ) : (
        <TextField label="How to reach you (optional)" value={contact} onChange={setContact} maxLength={200} hint="An email or handle. Only the person who reviews reports sees it." />
      )}

      <p className="r-field__error" role="alert">
        {failure}
      </p>
      <button type="submit" className="r-btn r-btn--main rep__send" aria-disabled={busy || undefined}>
        <span className="r-btn__face">{busy ? 'Sending' : 'Send report'}</span>
      </button>
    </form>
  )
}

function Sent({ report, onAgain, focus }: { report: ReportStatus; onAgain: () => void; focus: boolean }) {
  const [copied, setCopied] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const id = useId()
  useEffect(() => {
    if (focus) heading.current?.focus()
  }, [focus])
  const copy = () =>
    navigator.clipboard.writeText(report.ticket).then(
      () => setCopied(true),
      () => setCopied(false),
    )
  return (
    <section className="rep__form" aria-labelledby={id}>
      <h2 id={id} ref={heading} tabIndex={-1} className="r-big">
        Report received
      </h2>
      <div className="rep__ticket">
        <p>Your ticket number</p>
        <code>{report.ticket}</code>
        <button type="button" className="rep__plain" onClick={copy}>
          {copied ? 'Copied' : 'Copy number'}
        </button>
        <span className="r-vh" role="status">
          {copied ? 'Ticket number copied.' : ''}
        </span>
      </div>
      <p>Save it. It is how you check on this report.</p>
      <p>
        {!report.matched
          ? `We couldn't match that link to a clip, so nothing was hidden. A person still reads your report by ${when(report.dueAt)}. If you can, report again with the link from the clip's page.`
          : report.hidClip
            ? `We found the clip and hid it. A person reviews it by ${when(report.dueAt)}.`
            : isUrgent(report.reason)
              ? `We found the clip. A person has kept it after this kind of report before, so it stays up while they check again. They review it by ${when(report.dueAt)}.`
              : `A person reviews it by ${when(report.dueAt)}.`}
      </p>
      {report.reason === 'child_safety' && <ChildHelp />}
      <p className="rep__after">
        <Link href={`/report/${report.ticket}`}>Check this report</Link>
        <button type="button" className="rep__plain" onClick={onAgain}>
          Report another clip
        </button>
      </p>
    </section>
  )
}
