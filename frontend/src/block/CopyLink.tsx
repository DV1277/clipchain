'use client'
import { useState } from 'react'
import { Check, LinkSimple } from '@phosphor-icons/react'

export function CopyLink({ clipId }: { clipId: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/clip/${clipId}`)
      setState('copied')
      setTimeout(() => setState('idle'), 2500)
    } catch {
      setState('failed')
    }
  }
  return (
    <span className="copy">
      <button type="button" className="plainbtn" onClick={copy}>
        {state === 'copied' ? <Check size={18} weight="bold" aria-hidden /> : <LinkSimple size={18} weight="bold" aria-hidden />}
        {state === 'copied' ? 'Link copied' : 'Copy link'}
      </button>
      <span role="status" className={state === 'failed' ? 'copy__failed' : 'r-vh'}>
        {state === 'copied' && 'Link copied'}
        {state === 'failed' && `Copying is blocked here. The link is ${window.location.origin}/clip/${clipId}`}
      </span>
    </span>
  )
}
