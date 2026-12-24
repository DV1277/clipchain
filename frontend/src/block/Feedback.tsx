'use client'
import { useEffect, useState } from 'react'
import { WarningCircle } from '@phosphor-icons/react'
import { sendFeedback } from '@/score/api'
import { errorWords } from '@/score/errors'

const ANSWERS = [
  { label: 'Too low', felt: 'too_low' },
  { label: 'About right', felt: 'about_right' },
  { label: 'Too high', felt: 'too_high' },
] as const

const key = (clipId: string) => `clipchain-felt:${clipId}`

export function Feedback({ clipId, score, preview = false }: { clipId: string; score: string; preview?: boolean }) {
  const [state, setState] = useState<'open' | 'sending' | 'sent'>('open')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    try {
      setState(!preview && localStorage.getItem(key(clipId)) ? 'sent' : 'open')
    } catch {}
  }, [clipId, preview])

  const answer = async ({ felt }: (typeof ANSWERS)[number]) => {
    if (state !== 'open') return
    setState('sending')
    setError(null)
    try {
      if (!preview) await sendFeedback({ clipId, scoreFeltRight: felt })
      try {
        if (!preview) localStorage.setItem(key(clipId), '1')
      } catch {}
      setState('sent')
    } catch (err) {
      setError(errorWords(err))
      setState('open')
    }
  }

  return (
    <div className="felt">
      {state === 'sent' ? (
        <p role="status">Noted. Thanks.</p>
      ) : (
        <div role="group" aria-labelledby={`felt-${clipId}`}>
          <h2 id={`felt-${clipId}`}>Does {score} feel right?</h2>
          <div className="felt__row">
            {ANSWERS.map((a) => (
              <button key={a.label} type="button" className="felt__btn" aria-disabled={state === 'sending' || undefined} onClick={() => answer(a)}>
                {a.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="r-field__error">
          <WarningCircle size={18} weight="bold" aria-hidden />
          Didn’t save. {error}
        </p>
      )}
    </div>
  )
}
