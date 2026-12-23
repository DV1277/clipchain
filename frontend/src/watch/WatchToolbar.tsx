// Kind of clip, clip sound and Report. Report is never behind a menu.
import Link from 'next/link'
import { CaretDown, Flag, SpeakerHigh, SpeakerSlash } from '@phosphor-icons/react'

interface Props {
  kinds: string[]
  kind: string
  onKind: (kind: string) => void
  muted: boolean
  onMuted: (muted: boolean) => void
  /** The clip on screen; null on the last page, where there is none. */
  watchId: string | null
}

export function WatchToolbar({ kinds, kind, onKind, muted, onMuted, watchId }: Props) {
  return (
    <div className="wbar">
      <label className="wbar__kind">
        <span className="r-vh">Kind of clip</span>
        <select value={kind} onChange={(e) => onKind(e.target.value)}>
          <option value="">All kinds</option>
          {kinds.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <CaretDown size={16} weight="bold" aria-hidden />
      </label>
      <button type="button" className="wbar__btn" aria-pressed={!muted} onClick={() => onMuted(!muted)}>
        {muted ? <SpeakerSlash size={20} weight="bold" aria-hidden /> : <SpeakerHigh size={20} weight="bold" aria-hidden />}
        <span className="wbar__word">Clip sound</span>
      </button>
      {watchId && (
        <Link href={`/report?watch=${encodeURIComponent(watchId)}`} className="wbar__btn wbar__report" prefetch={false}>
          <Flag size={18} weight="bold" aria-hidden />
          Report
        </Link>
      )}
    </div>
  )
}
