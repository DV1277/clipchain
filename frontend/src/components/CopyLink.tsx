'use client'
import { useState } from 'react'
import { Button } from './ui'

export default function CopyLink({ clipId }: { clipId: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/clip/${clipId}`)
      setState('copied')
    } catch {
      setState('failed')
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Button variant="secondary" onClick={copy} className="w-full">
        {state === 'copied' ? 'Link copied' : 'Copy receipt link'}
      </Button>
      <span aria-live="polite" className="text-sm text-soft empty:hidden">
        {state === 'failed' && (
          <>
            This browser blocked copying. The link is{' '}
            <span className="break-all text-white">{`${window.location.origin}/clip/${clipId}`}</span>
          </>
        )}
      </span>
    </div>
  )
}
