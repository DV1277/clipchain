'use client'
// /score while a clip waits for signal.
import { HashFace, VideoFace } from '@/block/Face'
import { Button } from '@/ui/Button'
import type { Waiting } from './waiting'
import './pwa.css'

interface Props {
  clip: Waiting
  online: boolean
  error: string | null
  onSend: () => void
  onDiscard: () => void
}

export function WaitingScreen({ clip, online, error, onSend, onDiscard }: Props) {
  return (
    <div className="plain waiting">
      <h1 className="r-big">Saved</h1>
      <div className="waiting__clip">
        <VideoFace blob={clip.blob} start={clip.serverTrim?.start} end={clip.serverTrim?.end} fallback={<HashFace sha256={null} />} />
      </div>
      <p role="status">We’ll upload this when you’re back online and the app is open.</p>
      {error && <p role="alert">{error}</p>}
      {online && <Button onClick={onSend}>Send it now</Button>}
      <button type="button" className="plainbtn" onClick={onDiscard}>
        Don’t send it
      </button>
    </div>
  )
}
