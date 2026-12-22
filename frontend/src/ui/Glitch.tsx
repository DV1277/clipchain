'use client'
import { ElementType, useEffect, useRef, useState } from 'react'
import { isCalm } from './calm'

/** A heading that glitches once, for under a second, when it first scrolls into view. */
export function Glitch({ text, as: Tag = 'h2', className }: { text: string; as?: ElementType; className?: string }) {
  const ref = useRef<HTMLElement>(null)
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!ref.current || isCalm()) return
    let timer: ReturnType<typeof setInterval> | undefined
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      seen.disconnect()
      let n = 0
      timer = setInterval(() => {
        setOn(Math.random() > 0.4)
        if (++n > 12) {
          clearInterval(timer)
          setOn(false)
        }
      }, 70)
    }, { threshold: 0.5 })
    seen.observe(ref.current)
    return () => {
      seen.disconnect()
      clearInterval(timer)
    }
  }, [])
  return (
    <Tag ref={ref} className={['r-big', className].filter(Boolean).join(' ')}>
      {/* The two torn copies are CSS content, which screen readers announce too.
          So they hear the plain words once, and none of the effect. */}
      <span className="r-vh">{text}</span>
      <span className="r-glitch" data-text={text} data-on={on || undefined} aria-hidden>
        {text}
      </span>
    </Tag>
  )
}
