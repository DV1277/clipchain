'use client'
// Every face of the share sheet. Calm on purpose: it is consent. They take what
// they show as props, so the lab can draw each one.
import { FormEvent, useState } from 'react'
import { Check, Copy, LinkSimple, ShareNetwork, VideoCamera } from '@phosphor-icons/react'
import { SHARE_HOLD_DAYS, type ShareRequest, type ShareStatus } from '@shared/watch.ts'
import { Button } from '@/ui/Button'
import { HoldButton } from '@/ui/HoldButton'
import { TextField } from '@/ui/TextField'
import { TickBox } from '@/ui/TickBox'
import { StateNote } from './StateNote'

/** Take down, or withdraw a request, with a hold. */
export function TakeDown({ share, busy, error, onConfirm }: { share: ShareStatus; busy: boolean; error?: string | null; onConfirm: () => void }) {
  const live = share.state === 'live'
  return (
    <div className="stack sh-down">
      {/* A new button after a failure, so it can be held again. */}
      <HoldButton key={error ? 'failed' : 'ready'} busy={busy ? (live ? 'Taking it down' : 'Cancelling') : null} onConfirm={onConfirm}>
        {live ? 'Hold to take down' : 'Hold to cancel request'}
      </HoldButton>
      {error && (
        <p className="note note--bad" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

interface ChooseProps {
  share: ShareStatus | null
  /** Shown only while sharing is open. */
  sharingOpen: boolean
  canWatch: boolean
  signedIn: boolean
  busy: boolean
  error?: string | null
  onResult: () => void
  onWatch: () => void
  onTakeDown: () => void
}

export function ShareChoose({ share, sharingOpen, canWatch, signedIn, busy, error, onResult, onWatch, onTakeDown }: ChooseProps) {
  const inWatch = share?.state === 'asked' || share?.state === 'live'
  return (
    <div className="stack">
      <button type="button" className="sh-choice" onClick={onResult}>
        <LinkSimple size={24} weight="bold" aria-hidden />
        <span>
          <b>Send the result</b>
          <span>The score, the level and why. Never your video.</span>
        </span>
      </button>
      {share && <StateNote share={share} />}
      {!inWatch && sharingOpen && (
        <button type="button" className="sh-choice" disabled={!canWatch} onClick={onWatch}>
          <VideoCamera size={24} weight="bold" aria-hidden />
          <span>
            <b>{share ? 'Ask again for Watch' : 'Put it in Watch'}</b>
            <span>
              {!canWatch
                ? 'Only your scored clips can go in Watch.'
                : `Your video too, under your handle, after a person checks it.${signedIn ? '' : ' You’ll sign in first.'}`}
            </span>
          </span>
        </button>
      )}
      {share && inWatch && <TakeDown share={share} busy={busy} error={error} onConfirm={onTakeDown} />}
    </div>
  )
}

interface ResultProps {
  url: string
  /** The phone's own share sheet, where there is one. */
  onNative: (() => void) | null
  onBack?: () => void
}

export function ShareResult({ url, onNative, onBack }: ResultProps) {
  const [copied, setCopied] = useState<boolean | null>(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(null), 2500)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="stack">
      <p className="fine">Anyone with this link sees the score and the reasons. Your video stays private.</p>
      <label className="sh-link">
        <span className="r-vh">Link to the block</span>
        <input className="r-data" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
      </label>
      <Button wide onClick={() => void copy()} icon={copied ? <Check size={20} weight="bold" aria-hidden /> : <Copy size={20} weight="bold" aria-hidden />}>
        {copied ? 'Link copied' : 'Copy link'}
      </Button>
      {onNative && (
        <Button wide variant="second" onClick={onNative} icon={<ShareNetwork size={20} weight="bold" aria-hidden />}>
          Share
        </Button>
      )}
      <p className={copied === false ? 'note note--bad' : 'r-vh'} role="status">
        {copied && 'Link copied'}
        {copied === false && 'Copying is blocked here. Select the link and copy it.'}
      </p>
      {onBack && (
        <Button wide variant="quiet" onClick={onBack}>
          Back
        </Button>
      )}
    </div>
  )
}

const HANDLE = /^[a-z0-9_]{3,20}$/

export interface FormError {
  field: 'title' | 'handle' | 'ticks' | 'form'
  words: string
}

interface FormProps {
  title: string
  /** True when the account has no handle yet. */
  needsHandle: boolean
  busy: boolean
  error?: FormError | null
  onSend: (body: ShareRequest) => void
  onBack?: () => void
}

const TICKS = ['No recognisable people without their permission.', 'No private places.', 'Anyone can see this until I take it down.']

export function ShareForm({ title: suggested, needsHandle, busy, error: fromServer, onSend, onBack }: FormProps) {
  const [title, setTitle] = useState(suggested.slice(0, 120))
  const [place, setPlace] = useState('')
  const [handle, setHandle] = useState('')
  const [ticked, setTicked] = useState([false, false, false])
  const [own, setOwn] = useState<FormError | null>(null)
  // A second press gets a fresh shake.
  const [tries, setTries] = useState(0)
  const error = own ?? fromServer ?? null
  const at = (field: FormError['field']) => (error?.field === field ? error.words : null)
  const unticked = ticked.indexOf(false)

  const send = (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setTries((n) => n + 1)
    if (!title.trim()) return setOwn({ field: 'title', words: 'Give it a title.' })
    if (needsHandle && !HANDLE.test(handle)) return setOwn({ field: 'handle', words: 'Use 3 to 20 characters: a to z, 0 to 9 and _.' })
    if (unticked >= 0) return setOwn({ field: 'ticks', words: 'Tick all three boxes first.' })
    setOwn(null)
    onSend({
      title: title.trim(),
      place: place.trim() || null,
      ...(needsHandle && { handle }),
      confirmations: { peopleAgreed: true, noPrivatePlaces: true, publicUntilTakenDown: true },
    })
  }

  return (
    <form className="stack" onSubmit={send} noValidate>
      <TextField label="Title" value={title} onChange={setTitle} error={at('title')} maxLength={120} />
      <TextField label="Place (optional)" value={place} onChange={setPlace} hint="A town or an area. Not a home address." maxLength={80} />
      {needsHandle && (
        <TextField
          label="Choose a handle"
          value={handle}
          onChange={(v) => setHandle(v.toLowerCase())}
          hint="Watch shows this name. 3 to 20: a to z, 0 to 9 and _."
          error={at('handle')}
          maxLength={20}
        />
      )}
      <fieldset className="sh-ticks">
        <legend className="r-vh">Confirm all three</legend>
        {TICKS.map((words, i) => (
          <TickBox
            key={`${i}-${at('ticks') && !ticked[i] ? tries : 0}`}
            checked={ticked[i]}
            onChange={(v) => {
              setTicked((t) => t.map((was, n) => (n === i ? v : was)))
              if (own?.field === 'ticks') setOwn(null)
            }}
            error={i === unticked ? at('ticks') : null}
          >
            {words}
          </TickBox>
        ))}
      </fieldset>
      <p className="sh-check">A person checks it before it goes live. Until they do, we can keep your video up to {SHARE_HOLD_DAYS} days longer than usual.</p>
      {at('form') && (
        <p className="note note--bad" role="alert">
          {at('form')}
        </p>
      )}
      <Button type="submit" wide busy={busy ? 'Sending' : null}>
        Ask to share
      </Button>
      {onBack && (
        <Button wide variant="quiet" onClick={onBack}>
          Back
        </Button>
      )}
    </form>
  )
}

export function ShareSent({ share, onDone }: { share: ShareStatus; onDone: () => void }) {
  return (
    <div className="stack">
      <p className="ask">Sent for checking.</p>
      <p className="fine">A person checks it before it goes live. The block shows where it stands, and you can cancel any time.</p>
      <StateNote share={share} />
      <Button wide onClick={onDone}>
        Done
      </Button>
    </div>
  )
}
