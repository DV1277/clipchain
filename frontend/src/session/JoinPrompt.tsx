'use client'
// A wallet that already has its own clips. Nothing moves until the person says so.
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/ui/Button'
import { joinWallet } from './api'
import { wordsFor } from './words'

export interface Join {
  clipCount: number
  joinToken: string
}

export function JoinPrompt({ join, onJoined, onKeep }: { join: Join; onJoined: () => void; onKeep: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const n = join.clipCount
  // The question takes the focus, so it is heard before either button.
  const question = useRef<HTMLParagraphElement>(null)
  useEffect(() => question.current?.focus(), [])
  return (
    <div className="stack">
      <p ref={question} className="ask" tabIndex={-1} data-focus>
        This wallet already has {n} {n === 1 ? 'clip' : 'clips'}. Bring {n === 1 ? 'it' : 'them'} into this account?
      </p>
      <p className="fine">The wallet moves here too. If you say no, nothing changes.</p>
      {error && (
        <p className="note note--bad" role="alert">
          {error}
        </p>
      )}
      <Button
        wide
        busy={busy ? 'Moving' : null}
        onClick={async () => {
          setBusy(true)
          setError(null)
          try {
            await joinWallet(join.joinToken)
            onJoined()
          } catch (err) {
            setError(wordsFor(err))
            setBusy(false)
          }
        }}
      >
        {n === 1 ? 'Bring it in' : 'Bring them in'}
      </Button>
      <Button wide variant="quiet" onClick={() => !busy && onKeep()}>
        Keep them apart
      </Button>
    </div>
  )
}
