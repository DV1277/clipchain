'use client'
// Eight frames and two handles. Drag a handle, tap the strip, drag the chosen
// stretch, or use the arrow keys.
import { KeyboardEvent, PointerEvent, useEffect, useRef, useState } from 'react'
import { formatClock } from '@/lib/text'
import { readFrames } from './probe'
import type { Trim } from './store'

const FRAMES = 8
export type Edge = 'start' | 'end'

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

/** Moves one edge, dragging the other along to keep between 1 second and `max`. */
export function moveEdge(range: Trim, edge: Edge, to: number, duration: number, max: number): Trim {
  const least = Math.min(1, duration)
  if (edge === 'start') {
    const start = clamp(to, 0, duration - least)
    return { start, end: clamp(range.end, start + least, Math.min(duration, start + max)) }
  }
  const end = clamp(to, least, duration)
  return { start: clamp(range.start, Math.max(0, end - max), end - least), end }
}

interface Props {
  url: string
  duration: number
  max: number
  value: Trim
  onChange: (range: Trim, edge: Edge) => void
}

export function TrimStrip({ url, duration, max, value, onChange }: Props) {
  const strip = useRef<HTMLDivElement>(null)
  const drag = useRef<{ edge: Edge | 'window'; offset: number } | null>(null)
  const [frames, setFrames] = useState<(string | null)[]>(() => Array(FRAMES).fill(null))

  useEffect(() => {
    const stop = new AbortController()
    void readFrames(url, duration, FRAMES, (i, image) => setFrames((f) => f.map((v, j) => (j === i ? image : v))), stop.signal)
    return () => stop.abort()
  }, [url, duration])

  const timeAt = (clientX: number) => {
    const r = strip.current!.getBoundingClientRect()
    return clamp((clientX - r.left) / r.width, 0, 1) * duration
  }

  const move = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    const t = timeAt(e.clientX)
    if (d.edge !== 'window') return onChange(moveEdge(value, d.edge, t - d.offset, duration, max), d.edge)
    const length = value.end - value.start
    const start = clamp(t - d.offset, 0, duration - length)
    onChange({ start, end: start + length }, 'start')
  }

  const down = (e: PointerEvent) => {
    if (e.button !== 0) return
    const t = timeAt(e.clientX)
    const handle = (e.target as HTMLElement).closest<HTMLElement>('[data-edge]')?.dataset.edge as Edge | undefined
    const inside = t > value.start && t < value.end && value.end - value.start < duration - 0.05
    if (handle) drag.current = { edge: handle, offset: t - value[handle] }
    else if (inside) drag.current = { edge: 'window', offset: t - value.start }
    else {
      // A tap outside the chosen stretch brings the nearer handle there.
      const edge: Edge = t <= value.start ? 'start' : t >= value.end ? 'end' : t - value.start < value.end - t ? 'start' : 'end'
      drag.current = { edge, offset: 0 }
      onChange(moveEdge(value, edge, t, duration, max), edge)
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const key = (edge: Edge) => (e: KeyboardEvent) => {
    const step = e.shiftKey ? 5 : 0.5
    const to: Record<string, number> = {
      ArrowLeft: value[edge] - step,
      ArrowDown: value[edge] - step,
      ArrowRight: value[edge] + step,
      ArrowUp: value[edge] + step,
      PageDown: value[edge] - 5,
      PageUp: value[edge] + 5,
      Home: 0,
      End: duration,
    }
    if (!(e.key in to)) return
    e.preventDefault()
    onChange(moveEdge(value, edge, to[e.key], duration, max), edge)
  }

  const left = (value.start / duration) * 100
  const right = (value.end / duration) * 100

  return (
    <div className="trimstrip" onPointerDown={down} onPointerMove={move} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}>
      <div ref={strip} className="trimstrip__track">
        <div className="trimstrip__frames" aria-hidden>
          {frames.map((src, i) => (src ? <img key={i} src={src} alt="" draggable={false} /> : <i key={i} />))}
        </div>
        <div className="trimstrip__dim" style={{ left: 0, width: `${left}%` }} />
        <div className="trimstrip__dim" style={{ left: `${right}%`, right: 0 }} />
        <div className="trimstrip__window" style={{ left: `${left}%`, width: `${right - left}%` }} />
        {(['start', 'end'] as const).map((edge) => (
          <span
            key={edge}
            className="trimstrip__handle"
            data-edge={edge}
            role="slider"
            tabIndex={0}
            aria-label={edge === 'start' ? 'Start of the moment' : 'End of the moment'}
            aria-valuemin={0}
            aria-valuemax={Math.round(duration * 10) / 10}
            aria-valuenow={Math.round(value[edge] * 10) / 10}
            aria-valuetext={`${formatClock(value[edge])}, ${value[edge].toFixed(1)} seconds in`}
            style={{ left: `${edge === 'start' ? left : right}%` }}
            onKeyDown={key(edge)}
          />
        ))}
      </div>
    </div>
  )
}
