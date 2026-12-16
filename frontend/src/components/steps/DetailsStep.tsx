'use client'
import { FormEvent, useState } from 'react'
import { Button, Notice, Panel, Spinner, StepHeader } from '@/components/ui'
import { errorText } from '@/lib/text'

export interface Details {
  title: string
  location: string
  category: string
}

const FIELD =
  'min-h-12 w-full rounded-lg border border-white/30 bg-black/40 px-4 py-3 text-base text-white placeholder:text-mute focus:border-cyan'

export default function DetailsStep({
  fileName,
  categories,
  onSubmit,
  onBack,
}: {
  fileName: string
  categories: string[]
  onSubmit: (details: Details) => Promise<void>
  onBack: () => void
}) {
  const [details, setDetails] = useState<Details>({ title: '', location: '', category: '' })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const set = (key: keyof Details) => (e: { target: { value: string } }) =>
    setDetails((d) => ({ ...d, [key]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      await onSubmit({ ...details, title: details.title.trim(), location: details.location.trim() })
    } catch (err) {
      setError(errorText(err))
      setSubmitting(false)
    }
  }

  return (
    <Panel>
      <StepHeader title="Describe your clip" step={3} />
      <p className="leading-relaxed text-soft">
        <span className="break-all text-white">{fileName}</span> is uploaded. These details appear on your receipt, which
        anyone with the link can open. The models do not see your title or location, so they cannot change your score.
      </p>

      <form onSubmit={submit} className="flex flex-col gap-5">
        <div>
          <label htmlFor="title" className="mb-2 block font-medium text-white">
            Title
          </label>
          <input
            id="title"
            required
            maxLength={120}
            value={details.title}
            onChange={set('title')}
            placeholder="Waterspout off the pier"
            className={FIELD}
          />
        </div>
        <div>
          <label htmlFor="category" className="mb-2 block font-medium text-white">
            Category
          </label>
          <select id="category" required value={details.category} onChange={set('category')} className={FIELD}>
            <option value="" disabled className="bg-ink">
              Choose one
            </option>
            {categories.map((c) => (
              <option key={c} value={c} className="bg-ink">
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="location" className="mb-2 block font-medium text-white">
            Location <span className="font-normal text-mute">(optional)</span>
          </label>
          <input
            id="location"
            maxLength={120}
            value={details.location}
            onChange={set('location')}
            placeholder="City or region"
            aria-describedby="location-help"
            className={FIELD}
          />
          <p id="location-help" className="mt-2 text-sm text-mute">
            Leave out your home address.
          </p>
        </div>

        {error && <Notice tone="error">{error}</Notice>}

        <div className="flex flex-col gap-3">
          <Button type="submit" disabled={submitting}>
            {submitting ? (
              <>
                <Spinner /> Starting
              </>
            ) : (
              'Score my clip'
            )}
          </Button>
          <Button variant="secondary" onClick={onBack} disabled={submitting}>
            Use a different clip
          </Button>
        </div>
      </form>
    </Panel>
  )
}
