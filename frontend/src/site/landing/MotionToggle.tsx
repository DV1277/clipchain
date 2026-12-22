'use client'
import { useEffect, useState } from 'react'

/**
 * Stops the rain, chain, tape and goo wobble. It sets the same `data-calm` flag
 * the stage and the parts already read, so reduced motion and this switch give
 * the same still page.
 */
export function MotionToggle() {
  const [off, setOff] = useState(false)
  useEffect(() => setOff(document.documentElement.dataset.calm === 'true'), [])
  return (
    <button
      type="button"
      className="s-motion"
      aria-pressed={off}
      title={off ? 'Start the motion' : 'Pause the motion'}
      onClick={() => {
        document.documentElement.dataset.calm = String(!off)
        setOff(!off)
      }}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
        {off ? <path d="M3 2l11 6-11 6z" fill="currentColor" /> : <path d="M3 2h3.5v12H3zM9.5 2H13v12H9.5z" fill="currentColor" />}
      </svg>
      <span className="r-vh">Pause motion</span>
    </button>
  )
}
