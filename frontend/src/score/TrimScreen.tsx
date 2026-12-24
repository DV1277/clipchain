'use client'
// The chosen clip, the moment picker, the one tick box and the one button.
// Nothing leaves the device until that button is pressed.
import { useEffect, useRef, useState } from 'react'
import { WarningCircle } from '@phosphor-icons/react'
import { Button } from '@/ui/Button'
import { TickBox } from '@/ui/TickBox'
import { VideoFace } from '@/block/Face'
import { GooRim } from '@/block/GooRim'
import { formatClock, formatSize } from '@/lib/text'
import type { Probe } from './probe'
import type { Trim } from './store'
import { TrimStrip, type Edge } from './TrimStrip'

export interface Picked {
  file: File
  url: string
  /** Null when this browser cannot play the format. */
  probe: Probe | null
  /** The name of the whole picked file, worked out while the trim screen is up. */
  source: Promise<string | null>
}

interface Props {
  picked: Picked
  maxSeconds: number
  error: string | null
  onFeed: (trim: Trim | null) => void
  onChange: () => void
}

export function TrimScreen({ picked, maxSeconds, error, onFeed, onChange }: Props) {
  const { file, url, probe } = picked
  const duration = probe?.duration ?? 0
  const [range, setRange] = useState<Trim>({ start: 0, end: Math.min(duration, maxSeconds) })
  const [edge, setEdge] = useState<Edge>('start')
  const [ticked, setTicked] = useState(false)
  const [tickError, setTickError] = useState<string | null>(null)

  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    window.scrollTo({ top: 0 })
    heading.current?.focus({ preventScroll: true })
  }, [picked])

  const length = range.end - range.start
  const trimmed = probe !== null && (range.start > 0.05 || range.end < duration - 0.05)

  const named = (
    <div className="face face--named">
      <b>{file.name}</b>
      <span className="r-data">{formatSize(file.size)}</span>
      <p>This browser can’t play this format. The machine will check it.</p>
    </div>
  )

  return (
    <div className="trim">
      <div className="trim__clip">
        <GooRim level={0.01}>
          {probe ? <VideoFace blob={file} start={range.start} end={range.end} peek={range[edge]} ratio={probe.width / probe.height} fallback={named} /> : named}
        </GooRim>
      </div>

      <div className="trim__side">
        <h1 ref={heading} tabIndex={-1} className="r-big trim__title">
          {probe ? 'Pick the moment' : 'Got it'}
        </h1>

        {probe && (
          <div className="trim__pick">
            <TrimStrip
              url={url}
              duration={duration}
              max={maxSeconds}
              value={range}
              onChange={(next, moved) => {
                setRange(next)
                setEdge(moved)
              }}
            />
            <p className="trim__readout r-data">
              <span>
                {formatClock(range.start)} to {formatClock(range.end)}
              </span>
              <span>
                {Math.max(1, Math.round(length))} s of {maxSeconds} max
              </span>
            </p>
          </div>
        )}

        <div className="trim__go">
          <TickBox
            checked={ticked}
            onChange={(v) => {
              setTicked(v)
              if (v) setTickError(null)
            }}
            error={tickError}
          >
            <b>I filmed this and I’m 18+.</b> AI services (Google, TwelveLabs) watch it. Private. Deleted after 30 days unless you share it or the law requires us to keep it.
          </TickBox>
          {error && (
            <p role="alert" className="pick__error">
              <WarningCircle size={20} weight="bold" aria-hidden />
              {error}
            </p>
          )}
          <Button wide onClick={() => (ticked ? onFeed(trimmed ? range : null) : setTickError('Tick this first'))}>
            Feed it
          </Button>
          <button type="button" className="plainbtn" onClick={onChange}>
            Pick a different clip
          </button>
        </div>
      </div>
    </div>
  )
}
