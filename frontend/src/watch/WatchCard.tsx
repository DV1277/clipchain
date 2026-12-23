'use client'
// One clip in Watch: the video, who shared it, and the question. After a call,
// the reveal takes the question's place. It takes everything it shows as props,
// so the lab can draw every state without a server.
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, MapPin, Pause, Play, WarningCircle } from '@phosphor-icons/react'
import type { CallLevel, FeedItem, Reveal } from '@shared/watch.ts'
import { levelOf } from '@/block/copy'
import { Button } from '@/ui/Button'
import { Glitch } from '@/ui/Glitch'

export const CALL_WORDS: Record<CallLevel, string> = { rare: 'rare', seen: 'seen it' }

interface Props {
  item: FeedItem
  reveal: Reveal | null
  /** On screen now: it may play. */
  active: boolean
  /** Next to the one on screen: its video is worth fetching. */
  near: boolean
  /** Reduced motion or data saver: a still frame until a tap. */
  still: boolean
  muted: boolean
  onMuted: (muted: boolean) => void
  /** Which call is on its way. */
  busy?: CallLevel | null
  error?: string | null
  own: boolean
  /** The call was made just now, so the reveal arrives with a slam. */
  fresh?: boolean
  onCall: (level: CallLevel) => void
  onNext: () => void
}

/** Plays only when asked to, and never a flashing or still clip before a tap. */
function Media({ item, active, near, still, muted, onMuted }: Pick<Props, 'item' | 'active' | 'near' | 'still' | 'muted' | 'onMuted'>) {
  const video = useRef<HTMLVideoElement>(null)
  const waits = still || item.flashes
  /** null until the person presses: then what they asked for. */
  const [asked, setAsked] = useState<boolean | null>(null)
  const [playing, setPlaying] = useState(false)
  const [broken, setBroken] = useState(false)
  const [tall, setTall] = useState(false)
  const wanted = active && (asked ?? !waits)
  const mounted = Boolean(item.videoUrl) && near && (!waits || asked !== null)

  // Leaving a clip forgets the press, so it has to be made again.
  useEffect(() => {
    if (active) return
    setAsked(null)
    if (video.current) video.current.currentTime = 0
  }, [active])

  useEffect(() => {
    const v = video.current
    if (!v) return
    v.muted = muted
    if (!wanted) return v.pause()
    v.play().catch((err: DOMException) => {
      if (err.name !== 'NotAllowedError') return
      // Sound was refused without a press of its own: carry on silently.
      if (!v.muted) {
        v.muted = true
        onMuted(true)
        void v.play().catch(() => setAsked(false))
      } else setAsked(false)
    })
  }, [wanted, muted, mounted, onMuted])

  const label = playing ? 'Pause the clip' : 'Play the clip'
  return (
    <div className="wmedia" data-tall={tall || undefined}>
      {/* The clip's own frame fills the space around a wide or tall video. */}
      <img className="wmedia__wash" src={item.posterUrl} alt="" loading="lazy" />
      <img
        className="wmedia__frame"
        src={item.posterUrl}
        alt=""
        loading="lazy"
        ref={(img) => {
          if (img?.naturalWidth) setTall(img.naturalHeight > img.naturalWidth * 1.2)
        }}
        onLoad={(e) => setTall(e.currentTarget.naturalHeight > e.currentTarget.naturalWidth * 1.2)}
      />
      {mounted && !broken && (
        <video
          ref={video}
          className="wmedia__video"
          src={item.videoUrl}
          poster={item.posterUrl}
          muted
          loop
          playsInline
          preload={active ? 'auto' : 'metadata'}
          aria-label={item.title}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onError={() => setBroken(true)}
        />
      )}
      {broken ? (
        <p className="wmedia__note" role="alert">
          <WarningCircle size={20} weight="bold" aria-hidden />
          This clip won’t play. It may have been taken down.
        </p>
      ) : (
        <button
          type="button"
          className="wmedia__tap"
          data-playing={playing || undefined}
          // When words show on the button, they are its name, so speech and sight agree.
          aria-label={!playing && waits && asked === null ? undefined : label}
          onClick={() => setAsked(!playing)}
        >
          {!playing && (
            <span className="wmedia__badge" data-words={waits && asked === null ? true : undefined}>
              <Play size={24} weight="fill" aria-hidden />
              {waits && asked === null && <b>{item.flashes ? 'This clip flashes. Tap to play.' : 'Tap to play'}</b>}
            </span>
          )}
          {playing && (
            <span className="wmedia__pause">
              <Pause size={24} weight="fill" aria-hidden />
            </span>
          )}
        </button>
      )}
    </div>
  )
}

export function Meta({ item }: { item: FeedItem }) {
  const source = item.credit && /^https?:\/\//i.test(item.credit.sourceUrl) ? item.credit.sourceUrl : null
  return (
    <div className="wmeta">
      <p className="wmeta__title">{item.title}</p>
      {(item.handle || item.place) && (
        <p className="wmeta__who">
          {item.handle && <span>@{item.handle}</span>}
          {item.place && (
            <span>
              <MapPin size={16} weight="bold" aria-hidden />
              <span className="r-vh">Place: </span>
              {item.place}
            </span>
          )}
        </p>
      )}
      {item.isExample && (
        <p className="wmeta__credit">
          Example clip{item.credit && ` by ${item.credit.author}, ${item.credit.licence}`}.{' '}
          {source && (
            <a href={source} target="_blank" rel="noopener noreferrer">
              Source
              <ArrowUpRight size={14} weight="bold" aria-hidden />
              <span className="r-vh"> (opens in a new tab)</span>
            </a>
          )}
        </p>
      )}
    </div>
  )
}

function Revealed({ reveal, fresh, onNext }: { reveal: Reveal; fresh?: boolean; onNext: () => void }) {
  const level = levelOf(reveal.score)
  const score = reveal.score.toFixed(1)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (fresh) heading.current?.focus({ preventScroll: true })
  }, [fresh])
  const calls = reveal.calls
  return (
    <div className="wrev" data-tone={level.tone} data-fresh={fresh || undefined}>
      <h2 ref={heading} tabIndex={-1} className="wrev__head">
        <span className="r-vh">
          Score {score} out of 10, {level.label}. You said {CALL_WORDS[reveal.yourCall]}.
        </span>
        <span aria-hidden className="wrev__score">
          {score}
        </span>
        <span aria-hidden className="wrev__level">
          {level.label}
        </span>
      </h2>
      <div className="wrev__tally">
        <p>
          You said <b>{CALL_WORDS[reveal.yourCall]}</b>.
        </p>
        {calls ? (
          <>
            <span className="wrev__bar" aria-hidden>
              <i style={{ flexGrow: calls.rare }} />
              <i style={{ flexGrow: calls.seen }} />
            </span>
            <p className="wrev__counts r-data">
              <span>{calls.rare} said rare</span>
              <span>{calls.seen} said seen it</span>
            </p>
          </>
        ) : (
          <p className="wrev__counts">How others called it shows after 10 calls.</p>
        )}
      </div>
      <div className="wrev__acts">
        <Button small variant="second" onClick={onNext} icon={<ArrowDown className="wkey" size={18} weight="bold" aria-hidden />}>
          Next clip
        </Button>
        <Link href={`/clip/${reveal.clipId}`} className="plainbtn">
          See the block
        </Link>
      </div>
    </div>
  )
}

export function WatchCard({ item, reveal, active, near, still, muted, onMuted, busy, error, own, fresh, onCall, onNext }: Props) {
  return (
    <div className="wcard" data-called={Boolean(reveal) || undefined}>
      <div className="wcard__in">
        <Media item={item} active={active} near={near} still={still} muted={muted} onMuted={onMuted} />
        <div className="wcard__low">
          <Meta item={item} />
          <div className="wdock">
            {reveal ? (
              <Revealed reveal={reveal} fresh={fresh} onNext={onNext} />
            ) : own ? (
              <div className="wask">
                <h2 className="r-big wask__q">Your clip</h2>
                <p>You can’t guess your own. It’s in your chain.</p>
                <Button small variant="second" onClick={onNext}>
                  Next clip
                </Button>
              </div>
            ) : (
              <div className="wask">
                <Glitch text="Rare or not?" className="wask__q" />
                <div className="wask__two">
                  <Button
                    wide
                    busy={busy === 'rare' ? 'Sending' : null}
                    disabledReason={busy === 'seen' ? 'Sending your other call' : null}
                    onClick={() => onCall('rare')}
                    icon={<ArrowLeft className="wkey" size={20} weight="bold" aria-hidden />}
                  >
                    Rare
                  </Button>
                  <Button
                    wide
                    variant="uv"
                    busy={busy === 'seen' ? 'Sending' : null}
                    disabledReason={busy === 'rare' ? 'Sending your other call' : null}
                    onClick={() => onCall('seen')}
                    icon={<ArrowRight className="wkey" size={20} weight="bold" aria-hidden />}
                  >
                    Seen it
                  </Button>
                </div>
                {error && (
                  <p className="wask__error" role="alert">
                    <WarningCircle size={18} weight="bold" aria-hidden />
                    {error}
                  </p>
                )}
                <button type="button" className="plainbtn plainbtn--quiet" onClick={onNext}>
                  <ArrowDown className="wkey" size={18} weight="bold" aria-hidden />
                  Skip
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
