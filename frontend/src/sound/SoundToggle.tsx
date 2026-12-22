'use client'
import { useEffect, useState } from 'react'
import { onSound, setSound, soundOn } from './beat'

/** The header switch. Its four bars move with the music while it plays. */
export function SoundToggle() {
  const [on, setOn] = useState(false)
  useEffect(() => {
    setOn(soundOn())
    return onSound(setOn)
  }, [])
  return (
    <button type="button" className="r-sound" aria-pressed={on} onClick={() => setSound(!on)}>
      <i aria-hidden data-on={on || undefined}>
        <b />
        <b />
        <b />
        <b />
      </i>
      {on ? 'Sound on' : 'Sound off'}
    </button>
  )
}
