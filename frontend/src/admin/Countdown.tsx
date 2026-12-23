'use client'
import { useEffect, useState } from 'react'

const SOON_MS = 12 * 60 * 60 * 1000

function left(ms: number) {
  const s = Math.floor(Math.abs(ms) / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return `${h}h ${String(m).padStart(2, '0')}m ${String(s % 60).padStart(2, '0')}s`
}

/**
 * Time to a deadline, ticking every second. It is not a live region, so a screen
 * reader reads it when asked and never on its own.
 */
export function Countdown({ deadline }: { deadline: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [])
  const ms = deadline - now
  const state = ms < 0 ? 'over' : ms < SOON_MS ? 'soon' : undefined
  return (
    <span className="adm-count" data-state={state}>
      {state === 'over' ? `Overdue by ${left(ms)}` : `${left(ms)} left`}
      {state === 'soon' && ' · due soon'}
    </span>
  )
}
