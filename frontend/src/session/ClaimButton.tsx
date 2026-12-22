'use client'
// The one button that moves money: press and hold while it fills. It then stays
// put while the claim goes through, fills to the top when Solana confirms, and
// never says "sent" before that.
import { useEffect, useRef } from 'react'
import { isCalm } from '@/ui/calm'

const HOLD_MS = 800

export type ClaimButtonState = 'ready' | 'busy' | 'done'

export function ClaimButton({ state, children, onConfirm }: { state: ClaimButtonState; children: string; onConfirm: () => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  const frame = useRef(0)
  const pointer = useRef(false)
  const off = state !== 'ready'

  const set = (p: number) => ref.current?.style.setProperty('--hold', String(p))
  const release = () => {
    cancelAnimationFrame(frame.current)
    set(0)
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  useEffect(() => {
    if (state !== 'ready') ref.current?.style.removeProperty('--hold')
  }, [state])

  const confirm = () => {
    cancelAnimationFrame(frame.current)
    onConfirm()
  }

  return (
    <button
      ref={ref}
      type="button"
      className="r-btn r-btn--main r-btn--wide r-hold claimbtn"
      data-state={state}
      aria-disabled={off || undefined}
      aria-busy={state === 'busy' || undefined}
      onPointerDown={(e) => {
        if (off || e.button !== 0) return
        pointer.current = true
        if (isCalm()) return
        const start = performance.now()
        const tick = (now: number) => {
          const p = Math.min(1, (now - start) / HOLD_MS)
          set(p)
          if (p >= 1) confirm()
          else frame.current = requestAnimationFrame(tick)
        }
        frame.current = requestAnimationFrame(tick)
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        // A pointer press confirms by holding. A click from the keyboard or a
        // screen reader (detail 0), or with reduced motion, confirms at once.
        const fromPointer = pointer.current && e.detail > 0
        pointer.current = false
        if (off || (fromPointer && !isCalm())) return
        confirm()
      }}
    >
      <span className="r-btn__face">{children}</span>
    </button>
  )
}
