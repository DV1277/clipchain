'use client'
import { FormEvent, useEffect, useState } from 'react'
import { Feedback, postFeedback } from '@/lib/api'
import { Button, Notice, SectionTitle } from '@/components/ui'
import { errorText } from '@/lib/text'

const FELT_RIGHT = [
  ['yes', 'Yes'],
  ['no', 'No'],
  ['unsure', 'Not sure'],
] as const
const CLEAR = [
  ['yes', 'Yes'],
  ['partly', 'Partly'],
  ['no', 'No'],
] as const

function Choice<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string
  name: string
  options: readonly (readonly [T, string])[]
  value: T | null
  onChange: (v: T) => void
}) {
  return (
    <fieldset>
      <legend className="mb-2 font-medium text-white">{legend}</legend>
      <div className="grid grid-cols-3 gap-2">
        {options.map(([id, label]) => (
          <label
            key={id}
            className="flex min-h-12 cursor-pointer items-center justify-center rounded-lg border border-white/25 px-2 text-center text-white transition hover:border-cyan has-[:checked]:border-cyan has-[:checked]:bg-cyan has-[:checked]:font-semibold has-[:checked]:text-ink has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cyan"
          >
            <input type="radio" name={name} value={id} checked={value === id} onChange={() => onChange(id)} className="sr-only" />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

// Storage can be blocked in private windows. Forgetting is harmless.
const key = (clipId: string) => `clipchain-feedback-${clipId}`
const remember = (clipId: string) => {
  try {
    localStorage.setItem(key(clipId), '1')
  } catch {}
}
const alreadySent = (clipId: string) => {
  try {
    return localStorage.getItem(key(clipId)) === '1'
  } catch {
    return false
  }
}

export default function FeedbackForm({ clipId, scored }: { clipId: string; scored: boolean }) {
  const [felt, setFelt] = useState<Feedback['scoreFeltRight'] | null>(null)
  const [clear, setClear] = useState<Feedback['reasonClear'] | null>(null)
  const [comment, setComment] = useState('')
  const [state, setState] = useState<'open' | 'sending' | 'sent'>('open')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (alreadySent(clipId)) setState('sent')
  }, [clipId])

  if (state === 'sent') {
    return (
      <p role="status" className="text-soft">
        Thank you. Your answers were saved and will be used to improve the scoring.
      </p>
    )
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!felt || !clear) return setError('Answer the first two questions. The comment is optional.')
    setError(null)
    setState('sending')
    try {
      await postFeedback({ clipId, scoreFeltRight: felt, reasonClear: clear, comment: comment.trim() })
      remember(clipId)
      setState('sent')
    } catch (err) {
      setError(errorText(err))
      setState('open')
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <SectionTitle>Three quick questions</SectionTitle>
      <Choice legend={scored ? 'Did the score feel right?' : 'Did this result feel right?'} name="felt" options={FELT_RIGHT} value={felt} onChange={setFelt} />
      <Choice legend="Was the reason clear?" name="clear" options={CLEAR} value={clear} onChange={setClear} />
      <div>
        <label htmlFor="comment" className="mb-2 block font-medium text-white">
          What confused you? <span className="font-normal text-mute">(optional)</span>
        </label>
        <textarea
          id="comment"
          rows={3}
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          className="w-full rounded-lg border border-white/30 bg-black/40 px-4 py-3 text-base text-white"
        />
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <Button type="submit" variant="secondary" disabled={state === 'sending'}>
        {state === 'sending' ? 'Sending' : 'Send answers'}
      </Button>
    </form>
  )
}
