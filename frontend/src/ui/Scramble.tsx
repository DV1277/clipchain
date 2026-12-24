'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { isCalm } from './calm'

const GLYPHS = '01ABCDEF<>/#$%&*+='

/**
 * Text that decodes into place. Screen readers get the final words only: the
 * moving characters are hidden from them.
 *
 * `step` is the least time between changes, in ms. Small text can change on
 * every frame. Big type must pass one, or it flashes (WCAG 2.3.1).
 */
export function useScramble(text: string, ms = 420, step = 0) {
  const [shown, setShown] = useState(text)
  const frame = useRef(0)
  const changed = useRef(0)

  const run = useCallback(
    (to = text, duration = ms) => {
      cancelAnimationFrame(frame.current)
      if (isCalm()) return setShown(to)
      const start = performance.now()
      const tick = (now: number) => {
        // Kept across runs, so a new run cannot change the glyphs any sooner.
        if (now - changed.current < step) {
          frame.current = requestAnimationFrame(tick)
          return
        }
        changed.current = now
        const p = Math.min(1, (now - start) / duration)
        const done = Math.floor(p * to.length)
        setShown(
          to.slice(0, done) +
            [...to.slice(done)].map((c) => (c === ' ' || c === '\n' ? c : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join(''),
        )
        if (p < 1) frame.current = requestAnimationFrame(tick)
      }
      frame.current = requestAnimationFrame(tick)
    },
    [text, ms, step],
  )

  useEffect(() => {
    // With a step, the next run draws the new text, at the same slow pace.
    if (!step) setShown(text)
    return () => cancelAnimationFrame(frame.current)
  }, [text, step])

  return { shown, run }
}

/** Scrambles once when it scrolls into view, or whenever `text` changes if `onChange` is set. */
export function Scramble({ text, ms = 620, step = 0, onChange = false, className }: { text: string; ms?: number; step?: number; onChange?: boolean; className?: string }) {
  const { shown, run } = useScramble(text, ms, step)
  const ref = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (onChange) run(text, ms)
  }, [text, onChange, run, ms])

  useEffect(() => {
    if (onChange || !ref.current) return
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      run()
      seen.disconnect()
    }, { threshold: 0.5 })
    seen.observe(ref.current)
    return () => seen.disconnect()
  }, [onChange, run])

  return (
    <span ref={ref} className={className}>
      <span aria-hidden>{shown}</span>
      <span className="r-vh">{text}</span>
    </span>
  )
}
