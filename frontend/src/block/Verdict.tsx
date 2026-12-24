'use client'
// One finished clip: the loud part (score, level, clip, one sentence, bounty,
// one button) and, under it, the calm part (why, a question, the link).
import { CSSProperties, ReactNode, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, WarningCircle } from '@phosphor-icons/react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import type { ApiConfig } from '@shared/api.ts'
import type { FlowClip } from '@shared/flow.ts'
import { TellMe } from '@/pwa/TellMe'
import { Button } from '@/ui/Button'
import { Glitch } from '@/ui/Glitch'
import { openClaim, openNotify } from '@/session/entry'
import { formatDate, formatSol } from '@/lib/text'
import { useShell } from './nav'
import { titleOf, verdictOf, type Action } from './copy'
import { CopyLink } from './CopyLink'
import { Feedback } from './Feedback'
import { Why } from './Why'

// Only the owner needs it, so no one else's page waits for it.
const ShareEntry = dynamic(() => import('@/share/ShareEntry').then((m) => m.ShareEntry), { ssr: false })

export interface VerdictActions {
  /** Clear this clip and go back to the picker. */
  onAnother: () => void
  /** Score the same clip again. */
  onRetry: () => void
  /** Carry on an upload this device still holds; null when it holds none. */
  onResume: (() => void) | null
}

interface Props extends VerdictActions {
  clip: FlowClip
  config: ApiConfig
  face: ReactNode
  /** Play the goo opening and the slam: the verdict has just arrived. */
  reveal?: boolean
  /** Why the last attempt to carry on failed. */
  error?: string | null
  /** A measured fact under the sentence, such as how much was sent. */
  note?: string
  /** In the lab: no network, and it does not take over the page. */
  preview?: boolean
}

/** Black goo across the screen that snaps apart. */
function Maw() {
  const [open, setOpen] = useState(false)
  if (open) return null
  const teeth = 'M0 0H100V34c-4 0-4 14-8 14s-3-11-7-11-4 23-9 23-4-22-9-22-4 10-8 10-4-8-8-8-4 17-9 17-4-19-9-19-4 9-8 9-4-12-9-12-4 15-8 15S2 36 0 36z'
  return (
    <div className="maw" aria-hidden onAnimationEnd={() => setOpen(true)}>
      <svg className="maw__top" viewBox="0 0 100 60" preserveAspectRatio="none">
        <path d={teeth} />
      </svg>
      <svg className="maw__bottom" viewBox="0 0 100 60" preserveAspectRatio="none">
        <path d={teeth} />
      </svg>
    </div>
  )
}

export function Verdict({ clip, config, face, reveal = false, error, note, preview = false, onAnother, onRetry, onResume }: Props) {
  const v = verdictOf(clip, config)
  const heading = useRef<HTMLHeadingElement>(null)
  const router = useRouter()

  useEffect(() => {
    if (preview) return
    useShell.setState({ verdict: true })
    return () => useShell.setState({ verdict: false })
  }, [preview])

  useEffect(() => {
    if (!reveal) return
    window.scrollTo({ top: 0 })
    heading.current?.focus({ preventScroll: true })
  }, [reveal])

  if (!v) return null

  const owner = clip.isOwner
  const feedOwn = { label: 'Feed the machine', run: onAnother }
  const main: { label: string; run: () => void } | null = (() => {
    const run: Record<Action, () => void> = {
      claim: () => openClaim(clip),
      another: onAnother,
      notify: () => openNotify(clip),
      retry: onRetry,
      chain: () => router.push('/chain'),
      file: onAnother,
      resume: onResume ?? onAnother,
    }
    if (!owner && v.action !== 'another') return feedOwn
    if (v.action === 'claim') {
      if (clip.claim && clip.claim.status !== 'failed') return null
      if (v.bounty <= 0) return { label: 'Feed it another', run: onAnother }
    }
    if (v.action === 'resume' && !onResume) return { label: 'Feed it another', run: onAnother }
    return { label: v.button, run: run[v.action] }
  })()

  const title = titleOf(clip)
  // The big type is sized so that its longest word fits the narrowest phone.
  const longest = { '--n': Math.max(...v.big.split(' ').map((w) => w.length)) } as CSSProperties
  const Heading = preview ? 'h3' : 'h1'
  // The words glitch after the goo has opened and the slam has landed.
  const wait = reveal ? 900 : 0

  return (
    <article className="v" data-tone={v.tone} data-kind={v.score === null ? 'line' : 'score'} data-reveal={reveal || undefined}>
      <div className="v__flood">
        {reveal && <Maw />}
        <div className="v__grid">
          <Heading ref={heading} tabIndex={-1} className="v__head" style={longest}>
            {v.score === null ? (
              <>
                {(v.tone === 'bad' || v.tone === 'held') && <WarningCircle className="v__icon" weight="bold" aria-hidden />}
                <span className="r-vh">{v.big}</span>
                <span aria-hidden className="v__linewrap">
                  <Glitch as="span" text={v.big} className="v__line" delay={wait} />
                </span>
              </>
            ) : (
              <>
                <span className="r-vh">
                  Score {v.score} out of 10. {v.big}.
                </span>
                <span aria-hidden className="v__score" data-long={v.score.length > 3 || undefined}>
                  {v.score}
                </span>
                <span aria-hidden className="v__levelwrap">
                  <Glitch as="span" text={v.big} className="v__level" delay={wait} />
                </span>
              </>
            )}
          </Heading>

          <div className="v__face">{face}</div>

          <div className="v__text">
            <p className="v__plain">{v.plain}</p>
            {v.action === 'resume' && !onResume && <p className="v__sub">Resume it on the device you started on.</p>}
            {/* The kind is new in the contract and not yet in shared/api.ts. */}
            {(clip.duplicate?.kind as string | undefined) === 'source' && (
              <p className="v__sub">This video, or a part of it, was already fed in.</p>
            )}
            {v.score !== null && v.action !== 'claim' && title && <p className="v__sub">{title}</p>}
            {clip.demo && v.action === 'claim' && <p className="v__sub">This was a demo clip, so it pays nothing.</p>}
            {note && <p className="v__sub r-data">{note}</p>}
            {error && (
              <p role="alert" className="v__error">
                <WarningCircle size={20} weight="bold" aria-hidden />
                {error}
              </p>
            )}
          </div>

          <div className="v__act">
            {v.bounty > 0 && (
              <>
                <p className="v__bounty r-data">
                  <span>{clip.claim?.status === 'confirmed' ? 'Claimed' : 'Bounty'}</span>
                  <b>{formatSol(v.bounty)} test SOL</b>
                </p>
                <p className="v__sub">Test money. No cash value.</p>
              </>
            )}
            {clip.claim?.status === 'pending' && <p role="status">Waiting for Solana to confirm.</p>}
            {clip.claim?.status === 'failed' && <p role="alert">It didn’t go through. Nothing was sent.</p>}
            {clip.claim?.explorerUrl && (
              <a className="v__tx" href={clip.claim.explorerUrl} target="_blank" rel="noopener noreferrer">
                See the transaction <ArrowUpRight size={16} weight="bold" aria-hidden />
                <span className="r-vh"> (opens in a new tab)</span>
              </a>
            )}
            {main && owner && v.action === 'notify' && !preview ? (
              <TellMe label={main.label} />
            ) : (
              main && (
                <Button wide variant="second" onClick={main.run}>
                  {main.label}
                </Button>
              )
            )}
          </div>
        </div>
      </div>

      <div className="v__after">
        {clip.hiddenFromOthers && (
          <p role="status" className="v__error">
            <WarningCircle size={20} weight="bold" aria-hidden />
            Only you can see this page, because of a report about this clip.
          </p>
        )}
        <Why clip={clip} />
        {owner && v.score !== null && <Feedback clipId={clip.id} score={v.score} preview={preview} />}
        <div className="v__links">
          {/* The owner's sheet holds the link too, and the way into Watch. */}
          {owner && clip.status === 'scored' && !preview ? (
            <ShareEntry clip={{ id: clip.id, title: title ?? 'Untitled clip', canWatch: !clip.demo }} />
          ) : (
            clip.status !== 'awaiting_upload' && <CopyLink clipId={clip.id} />
          )}
          {main && !['Feed it another', 'Feed the machine', 'Try another file'].includes(main.label) && (
            <button type="button" className="plainbtn" onClick={onAnother}>
              {owner ? 'Feed it another' : 'Feed the machine'}
            </button>
          )}
          {!main && (
            <button type="button" className="plainbtn" onClick={onAnother}>
              Feed it another
            </button>
          )}
        </div>
        {clip.status !== 'awaiting_upload' && (
          <p className="v__meta r-data">
            Block {clip.sha256 ? clip.sha256.slice(0, 12) : clip.id.slice(0, 8)}, {formatDate(clip.createdAt)}
          </p>
        )}
      </div>
    </article>
  )
}
