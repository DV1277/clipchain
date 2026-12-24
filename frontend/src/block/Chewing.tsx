'use client'
// The machine chews. Every line is a stage that is really happening: the
// upload is measured here, the rest is reported by the server. No percentages.
import { ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { WarningCircle } from '@phosphor-icons/react'
import type { ChewStage } from '@shared/flow.ts'
import { isIOS } from '@/pwa/platform'
import { usePing } from '@/pwa/push'
import { Button } from '@/ui/Button'
import '@/pwa/pwa.css'
import { formatSent } from '@/lib/text'
import { CopyLink } from './CopyLink'
import { GooRim } from './GooRim'
import { Rain } from './Rain'

export type ChewStep = 'preparing' | 'uploading' | 'finishing' | 'queued' | ChewStage

const STEPS: Record<ChewStep, { at: number; line: string; spoken: string }> = {
  preparing: { at: 0, line: 'Getting it ready here', spoken: 'Getting your clip ready.' },
  uploading: { at: 0, line: 'Uploading', spoken: 'Uploading your clip.' },
  finishing: { at: 0, line: 'Finishing the upload', spoken: 'Finishing the upload.' },
  queued: { at: 1, line: 'Waiting for the machine', spoken: 'Waiting for the machine.' },
  reading_frames: { at: 1, line: 'Reading frames', spoken: 'Reading frames.' },
  hunting_copies: { at: 2, line: 'Hunting for copies', spoken: 'Hunting for copies.' },
  weighing_odds: { at: 3, line: 'Weighing the odds', spoken: 'Weighing the odds.' },
}
const TRACK = ['Upload', 'Frames', 'Copies', 'Odds']
const GOO = [0.01, 0.08, 0.15, 0.23]

const never = () => () => {}

/** While the machine works: a ping is offered where this device can get one. */
function WhileYouWait() {
  const { state, busy, failed, ping } = usePing('scoreReady')
  if (state !== 'ready' && state !== 'on') return <p className="chew__note">Close this if you want. The result waits at this link.</p>
  return (
    <>
      <p className="chew__note">Close this if you want. We’ll ping you.</p>
      {state === 'on' ? (
        <p className="pwa__done" role="status">
          Notifications are on.
        </p>
      ) : (
        <Button variant="second" busy={busy ? 'Turning on' : null} onClick={() => void ping()}>
          Turn on notifications
        </Button>
      )}
      {failed && (
        <p className="chew__note" role="alert">
          Couldn’t turn them on. Try again.
        </p>
      )}
    </>
  )
}

interface Props {
  step: ChewStep
  sent?: number
  total?: number
  face: ReactNode
  sha256: string | null
  clipId: string | null
  onCancel?: () => void
  /** Leave this one cooking and pick another. */
  onAnother?: () => void
  /** Something is wrong right now, such as no signal. */
  notice?: string | null
}

export function Chewing({ step, sent = 0, total = 0, face, sha256, clipId, onCancel, onAnother, notice }: Props) {
  const { at, spoken } = STEPS[step]
  let { line } = STEPS[step]
  if (step === 'uploading' && total > 0) line = `Uploading ${formatSent(sent, total)}`
  const scoring = at > 0
  const iphone = useSyncExternalStore(never, isIOS, () => false)

  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!scoring) return
    const timer = setTimeout(() => setSlow(true), 90_000)
    return () => clearTimeout(timer)
  }, [scoring])

  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])

  return (
    <div className="chew">
      <h1 ref={heading} tabIndex={-1} className="chew__title r-big">
        {scoring ? 'Chewing' : 'Swallowing'}
      </h1>

      <div className="chew__clip">
        <GooRim level={GOO[at]}>
          <div className="chew__tint">
            {face}
            <Rain sha256={sha256} />
          </div>
        </GooRim>
      </div>

      <div className="chew__under">
        <p className="chew__line r-data" aria-hidden={step !== 'uploading' || undefined}>
          {line}
        </p>
        <p role="status" className="r-vh">
          {spoken}
        </p>

        <ol className="track" aria-label="Stages">
          {TRACK.map((name, i) => (
            <li key={name} data-state={i < at ? 'done' : i === at ? 'now' : 'next'} aria-current={i === at ? 'step' : undefined}>
              <i aria-hidden />
              {name}
              {i < at && <span className="r-vh"> done</span>}
            </li>
          ))}
        </ol>

        {notice && (
          <p role="alert" className="r-field__error">
            <WarningCircle size={18} weight="bold" aria-hidden />
            {notice}
          </p>
        )}
        {slow && scoring && <p className="chew__slow">This one is taking longer than usual.</p>}

        {scoring && clipId ? (
          <>
            <WhileYouWait />
            <CopyLink clipId={clipId} />
            {onAnother && (
              <button type="button" className="plainbtn plainbtn--quiet" onClick={onAnother}>
                Feed another while this cooks
              </button>
            )}
          </>
        ) : (
          onCancel && (
            <>
              <p className="chew__note">
                {iphone ? 'Keep Clipchain open until this finishes.' : 'Keep this page open until it’s in. If it stops, you can resume.'}
              </p>
              <button type="button" className="plainbtn" onClick={onCancel}>
                Cancel upload
              </button>
            </>
          )
        )}
      </div>
    </div>
  )
}
