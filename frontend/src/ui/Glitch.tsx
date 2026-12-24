'use client'
import { ElementType, useEffect, useRef, useState } from 'react'
import { isCalm } from './calm'

// Big type must not flash more than three times a second (WCAG 2.3.1). So a
// burst is three jolts, each one on and off once: three flashes in all.
/** When each jolt starts and ends, in ms. */
const JOLTS = [[0, 140], [360, 500], [720, 860]]
/** The next burst anywhere on the page waits this long, so two never add up. */
const APART = 1500
let free = 0

/** A heading that glitches once, for under a second, when it first scrolls into view. */
export function Glitch({ text, as: Tag = 'h2', className, delay = 0 }: { text: string; as?: ElementType; className?: string; delay?: number }) {
  const ref = useRef<HTMLElement>(null)
  const [jolt, setJolt] = useState(0)
  useEffect(() => {
    if (!ref.current || isCalm()) return
    let timers: ReturnType<typeof setTimeout>[] = []
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      seen.disconnect()
      const now = performance.now()
      const start = Math.max(now + delay, free)
      free = start + APART
      timers = JOLTS.flatMap(([from, to], i) => [
        setTimeout(() => setJolt(i + 1), start - now + from),
        setTimeout(() => setJolt(0), start - now + to),
      ])
    }, { threshold: 0.5 })
    seen.observe(ref.current)
    return () => {
      seen.disconnect()
      timers.forEach(clearTimeout)
      setJolt(0)
    }
    // Once per heading: a later change of delay must not set it off again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <Tag ref={ref} className={['r-big', className].filter(Boolean).join(' ')}>
      {/* The two torn copies are CSS content, which screen readers announce too.
          So they hear the plain words once, and none of the effect. */}
      <span className="r-vh">{text}</span>
      <span className="r-glitch" data-text={text} data-on={jolt || undefined} aria-hidden>
        {text}
      </span>
    </Tag>
  )
}
