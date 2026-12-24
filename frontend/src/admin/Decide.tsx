'use client'
// The right-hand column: what can be decided about the item, and the keys for
// it. Anything that publishes, rejects or removes takes a second step.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { AdminReport, HeldClip, HeldDecision, ReportDecision, SharingDecision, SharingRequest } from '@shared/watch.ts'
import { PRESERVATION_YEARS, URGENT_REASONS } from '@shared/watch.ts'
import { useKeys } from './keys'
import { wordsFor } from './words'

export interface Actions {
  preview: (clipId: string, reason: string) => Promise<string>
  held: (clipId: string, body: HeldDecision) => Promise<void>
  sharing: (clipId: string, body: SharingDecision) => Promise<void>
  report: (ticket: string, body: ReportDecision) => Promise<void>
}

/** Which step is open, with the focus moved into it. */
function useStep<T extends string>() {
  const [step, setStep] = useState<T | null>(null)
  const target = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (step) target.current?.focus()
  }, [step])
  const open = (next: T) => (next === step ? target.current?.focus() : setStep(next))
  const ref = (el: HTMLElement | null) => {
    if (el) target.current = el
  }
  return { step, open, close: () => setStep(null), ref }
}

/** One request at a time, and its failure in words. */
function useSend() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lock = useRef(false)
  const send = async (run: () => Promise<unknown>) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError(null)
    try {
      await run()
    } catch (err) {
      setError(wordsFor(err))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return { busy, error, setError, send }
}

/** Enter sends, Shift+Enter is a new line, Escape closes the step. */
const field = (submit: () => void, cancel: () => void) => (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    e.preventDefault()
    ;(e.target as HTMLElement).blur()
    cancel()
  } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
    e.preventDefault()
    submit()
  }
}

function Btn({ kind, onClick, children, disabled, refTo, k }: { kind?: 'main' | 'bad'; onClick: () => void; children: ReactNode; disabled?: boolean; refTo?: (el: HTMLElement | null) => void; k?: string }) {
  return (
    <button ref={refTo} type="button" className="adm-btn" data-kind={kind} onClick={onClick} aria-disabled={disabled || undefined} aria-keyshortcuts={k}>
      {children}
      {k && <kbd aria-hidden>{k}</kbd>}
    </button>
  )
}

const Problem = ({ text }: { text: string | null }) => (
  <p className="adm-error" role="alert">
    {text}
  </p>
)

export function HeldDecide({ clip, keys, actions }: { clip: HeldClip; keys: boolean; actions: Actions }) {
  const [score, setScore] = useState('')
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const scoreBox = useRef<HTMLInputElement>(null)
  const id = useId()
  const { step, open, close, ref } = useStep<'reason' | 'confirm'>()
  const { busy, error, setError, send } = useSend()

  const approve = () => {
    close()
    if (!score.trim()) {
      setError('Give a score first.')
      return scoreBox.current?.focus()
    }
    if (!/^(10(\.0)?|\d(\.\d)?)$/.test(score.trim())) {
      setError('Use a number from 0.0 to 10.0, with one decimal at most.')
      return scoreBox.current?.focus()
    }
    void send(() => actions.held(clip.clipId, { decision: 'approve', score: score.trim() }))
  }
  const show = () => {
    if (!reason.trim()) return setError('Write the reason first.')
    void send(async () => {
      setMessage(await actions.preview(clip.clipId, reason.trim()))
      open('confirm')
    })
  }
  const reject = () => void send(() => actions.held(clip.clipId, { decision: 'reject', reason: reason.trim() }))

  useKeys(keys, {
    a: () => {
      close()
      scoreBox.current?.focus()
    },
    r: () => (step === 'confirm' ? reject() : open('reason')),
  })

  return (
    <>
      <section className="adm-choice">
        <h3>Approve with a score</h3>
        <label htmlFor={`${id}score`}>Score, 0.0 to 10.0. Bounties start at 6.0.</label>
        <div className="adm-row">
          <input
            id={`${id}score`}
            ref={scoreBox}
            className="adm-input adm-input--score"
            inputMode="decimal"
            autoComplete="off"
            maxLength={4}
            value={score}
            onChange={(e) => setScore(e.target.value)}
            onKeyDown={field(approve, () => setError(null))}
          />
          <Btn kind="main" onClick={approve} disabled={busy} k="A">
            Approve
          </Btn>
        </div>
      </section>

      <section className="adm-choice">
        <h3>Reject</h3>
        {!step && (
          <Btn kind="bad" onClick={() => open('reason')} k="R">
            Write a reason
          </Btn>
        )}
        {step === 'reason' && (
          <>
            <label htmlFor={`${id}reason`}>Reason. The person will read it.</label>
            <textarea id={`${id}reason`} ref={ref} className="adm-input" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={field(show, close)} />
            <div className="adm-row">
              <Btn onClick={show} disabled={busy}>
                Show the message
              </Btn>
              <Btn onClick={close}>Cancel</Btn>
            </div>
          </>
        )}
        {step === 'confirm' && (
          <>
            <p id={`${id}read`}>The person will read exactly this:</p>
            <blockquote className="adm-message">{message}</blockquote>
            <div className="adm-row">
              <button ref={ref} type="button" className="adm-btn" data-kind="bad" onClick={reject} aria-disabled={busy || undefined} aria-describedby={`${id}read`} aria-keyshortcuts="R">
                Reject and send this
                <kbd aria-hidden>R</kbd>
              </button>
              <Btn onClick={() => open('reason')}>Change the reason</Btn>
            </div>
          </>
        )}
      </section>
      <Problem text={error} />
    </>
  )
}

export function SharingDecide({ request, keys, actions }: { request: SharingRequest; keys: boolean; actions: Actions }) {
  const [reason, setReason] = useState('')
  const id = useId()
  const { step, open, close, ref } = useStep<'publish' | 'refuse'>()
  const { busy, error, setError, send } = useSend()
  const blocked = request.underReview ? 'A report about this clip is open. Decide the report first.' : !request.videoAvailable ? 'The video has been deleted, so this can only be refused.' : null

  const approve = () => (blocked ? setError(blocked) : step === 'publish' ? void send(() => actions.sharing(request.clipId, { decision: 'approve' })) : open('publish'))
  const refuse = () => {
    if (!reason.trim()) return setError('Write the reason first.')
    void send(() => actions.sharing(request.clipId, { decision: 'refuse', reason: reason.trim() }))
  }

  useKeys(keys, { a: approve, r: () => open('refuse') })

  return (
    <>
      <section className="adm-choice">
        <h3>Approve</h3>
        {blocked && <p>{blocked}</p>}
        {!blocked && step !== 'publish' && (
          <Btn kind="main" onClick={approve} k="A">
            Approve
          </Btn>
        )}
        {!blocked && step === 'publish' && (
          <>
            <p id={`${id}publishes`}>Anyone will be able to see this video in Watch.</p>
            <div className="adm-row">
              <button ref={ref} type="button" className="adm-btn" data-kind="main" onClick={approve} aria-disabled={busy || undefined} aria-describedby={`${id}publishes`} aria-keyshortcuts="A">
                Publish to Watch
                <kbd aria-hidden>A</kbd>
              </button>
              <Btn onClick={close}>Cancel</Btn>
            </div>
          </>
        )}
      </section>

      <section className="adm-choice">
        <h3>Refuse</h3>
        {step !== 'refuse' ? (
          <Btn kind="bad" onClick={() => open('refuse')} k="R">
            Write a reason
          </Btn>
        ) : (
          <>
            <label htmlFor={`${id}refusal`}>Reason. The owner sees it exactly as written.</label>
            <textarea id={`${id}refusal`} ref={ref} className="adm-input" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={field(refuse, close)} />
            <div className="adm-row">
              <Btn kind="bad" onClick={refuse} disabled={busy}>
                Refuse with this reason
              </Btn>
              <Btn onClick={close}>Cancel</Btn>
            </div>
          </>
        )}
      </section>
      <Problem text={error} />
    </>
  )
}

export function ReportDecide({ report, keys, actions }: { report: AdminReport; keys: boolean; actions: Actions }) {
  const [note, setNote] = useState('')
  const [number, setNumber] = useState('')
  const id = useId()
  const { step, open, close, ref } = useStep<'take_down' | 'keep' | 'close' | 'ncmec'>()
  const { busy, error, setError, send } = useSend()
  const urgent = URGENT_REASONS.includes(report.reason)

  const decide = (action: ReportDecision['action']) => void send(() => actions.report(report.ticket, { action, note: action === 'keep' ? note.trim() : undefined }))
  const takeDown = () => (!report.clipId ? setError('This report matched no clip, so there is nothing to take down.') : step === 'take_down' ? decide('take_down') : open('take_down'))
  const keep = () => (note.trim() ? decide('keep') : setError('Write a note first.'))
  const shut = () => (step === 'close' ? decide('close') : open('close'))
  const reported = () =>
    number.trim()
      ? void send(() => actions.report(report.ticket, { action: 'report_ncmec', cybertipReport: number.trim() }))
      : setError('Enter the CyberTipline report number first.')

  useKeys(keys, { r: takeDown, a: () => open('keep'), c: shut })

  const returns = urgent && report.clipId ? ' If no other urgent report is hiding this clip, its result page comes back and it can show in Watch again.' : ''

  return (
    <>
      {report.reason === 'child_safety' && report.clipId && (
        <section className="adm-choice">
          <h3>Reported to NCMEC</h3>
          {step !== 'ncmec' ? (
            <Btn kind="bad" onClick={() => open('ncmec')}>
              Enter the report number
            </Btn>
          ) : (
            <>
              <label htmlFor={`${id}cybertip`}>
                CyberTipline report number. Use this once you have sent the report. The clip is removed for good and its files are kept apart for {PRESERVATION_YEARS} year. This can’t be undone here.
              </label>
              <input id={`${id}cybertip`} ref={ref} className="adm-input" autoComplete="off" maxLength={100} value={number} onChange={(e) => setNumber(e.target.value)} onKeyDown={field(reported, close)} />
              <div className="adm-row">
                <Btn kind="bad" onClick={reported} disabled={busy}>
                  Remove and keep the files
                </Btn>
                <Btn onClick={close}>Cancel</Btn>
              </div>
            </>
          )}
        </section>
      )}
      <section className="adm-choice">
        <h3>Take down</h3>
        {!report.clipId ? (
          <p>
            No clip matched, so there is nothing to take down. Find it, report it by its link on /report, then{' '}
            {report.reason === 'child_safety' ? 'decide that report.' : 'take that report down.'}
          </p>
        ) : step !== 'take_down' ? (
          <Btn kind="bad" onClick={takeDown} k="R">
            Take down
          </Btn>
        ) : (
          <>
            <p id={`${id}gone`}>The clip leaves Watch for good and can’t be shared again. Its result page is hidden from everyone but the owner. Other open reports about it are closed too{report.reason === 'child_safety' ? '' : ', except child-safety ones'}. This can’t be undone here.</p>
            <div className="adm-row">
              <button ref={ref} type="button" className="adm-btn" data-kind="bad" onClick={takeDown} aria-disabled={busy || undefined} aria-describedby={`${id}gone`} aria-keyshortcuts="R">
                Take it down
                <kbd aria-hidden>R</kbd>
              </button>
              <Btn onClick={close}>Cancel</Btn>
            </div>
          </>
        )}
      </section>

      <section className="adm-choice">
        <h3>Keep with a note</h3>
        {step !== 'keep' ? (
          <Btn onClick={() => open('keep')} k="A">
            Write a note
          </Btn>
        ) : (
          <>
            <label htmlFor={`${id}note`}>
              Why it stays. The reporter does not see it.{returns}
              {urgent && report.clipId && (report.reason === 'child_safety' ? ' A later child-safety report will still hide it.' : ' Later reports for this reason will not hide it.')}
            </label>
            <textarea id={`${id}note`} ref={ref} className="adm-input" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={field(keep, close)} />
            <div className="adm-row">
              <Btn kind="main" onClick={keep} disabled={busy}>
                Keep the clip
              </Btn>
              <Btn onClick={close}>Cancel</Btn>
            </div>
          </>
        )}
      </section>

      <section className="adm-choice">
        <h3>Close</h3>
        {step !== 'close' ? (
          <Btn onClick={shut} k="C">
            Close
          </Btn>
        ) : (
          <>
            <p id={`${id}closing`}>Finishes this report without removing the clip.{returns}</p>
            <div className="adm-row">
              <button ref={ref} type="button" className="adm-btn" onClick={shut} aria-disabled={busy || undefined} aria-describedby={`${id}closing`} aria-keyshortcuts="C">
                Close this report
                <kbd aria-hidden>C</kbd>
              </button>
              <Btn onClick={close}>Cancel</Btn>
            </div>
          </>
        )}
      </section>
      <Problem text={error} />
    </>
  )
}
