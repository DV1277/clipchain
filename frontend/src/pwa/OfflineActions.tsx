'use client'
// Plain links on purpose: with no signal, a full page load is what reads the
// saved copy.
import { Button } from '@/ui/Button'

export function OfflineActions() {
  return (
    <div className="offline__acts">
      <Button wide onClick={() => window.location.reload()}>
        Try again
      </Button>
      <a href="/chain">Your chain</a>
      <a href="/score">Pick a clip</a>
    </div>
  )
}
