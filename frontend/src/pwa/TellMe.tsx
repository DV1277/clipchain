'use client'
// "Tell me when it's decided", on a held verdict.
import { useState } from 'react'
import { Button } from '@/ui/Button'
import { usePing, type PushState } from './push'
import './pwa.css'

const WHY: Partial<Record<PushState, string>> = {
  'install-first': 'Add Clipchain to your Home Screen to get notifications. Until then, the verdict shows up at this link.',
  blocked: 'Notifications are blocked in your settings. The verdict shows up at this link.',
  unsupported: 'This browser can’t notify you. The verdict shows up at this link.',
  off: 'Notifications aren’t available right now. The verdict shows up at this link.',
}

export function TellMe({ label }: { label: string }) {
  const { state, busy, failed, ping } = usePing('decided')
  const [asked, setAsked] = useState(false)

  if (state === 'on') {
    return (
      <p className="pwa__done" role="status">
        We’ll ping you when it’s decided.
      </p>
    )
  }
  return (
    <>
      <Button
        wide
        variant="second"
        busy={busy ? 'Turning on' : null}
        onClick={() => {
          setAsked(true)
          if (state === 'ready') void ping()
        }}
      >
        {label}
      </Button>
      <p className="v__sub" role="status">
        {failed ? 'Couldn’t turn notifications on. Try again.' : asked ? WHY[state] : null}
      </p>
    </>
  )
}
