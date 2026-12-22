'use client'
import { useEffect, useRef, useState } from 'react'
import { isCalm } from './calm'

const HOLD_MS = 800

/**
 * Press and hold to confirm, for the one action that moves money. Keyboard and
 * screen reader users press it once: a click with no pointer still confirms.
 */
export function HoldButton({ children, onConfirm, busy = null }: { children: string; onConfirm: () => void; busy?: string | null }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [done, setDone] = useState(false)
  const frame = useRef(0)
  const start = useRef(0)
  const pointer = useRef(false)

  const set = (p: number) => ref.current?.style.setProperty('--hold', String(p))
  const release = () => {
    cancelAnimationFrame(frame.current)
    if (!done) set(0)
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const confirm = () => {
    setDone(true)
    set(1)
    onConfirm()
  }

  return (
    <button
      ref={ref}
      type="button"
      className="r-btn r-btn--main r-btn--wide r-hold"
      data-done={done || undefined}
      aria-busy={Boolean(busy) || undefined}
      onPointerDown={(e) => {
        if (busy || done || e.button !== 0) return
        pointer.current = true
        if (isCalm()) return
        start.current = performance.now()
        const tick = (now: number) => {
          const p = Math.min(1, (now - start.current) / HOLD_MS)
          set(p)
          if (p >= 1) confirm()
          else frame.current = requestAnimationFrame(tick)
        }
        frame.current = requestAnimationFrame(tick)
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onClick={(e) => {
        // A pointer press confirms by holding. A click from the keyboard or a
        // screen reader (detail 0), or with reduced motion, confirms at once.
        const fromPointer = pointer.current && e.detail > 0
        pointer.current = false
        if (busy || done || (fromPointer && !isCalm())) return
        confirm()
      }}
    >
      <span className="r-btn__face">{busy || (done ? 'Sent' : children)}</span>
    </button>
  )
}
