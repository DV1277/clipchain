// Watch when there is no clip to show: closed, loading, offline, empty, broken.
import type { ReactNode } from 'react'
import { Rain } from '@/block/Rain'
import { Button } from '@/ui/Button'
import { Glitch } from '@/ui/Glitch'

/** A big line, a plain one, and at most one button. */
export function WatchMessage({ title, children, action, as = 'h1' }: { title: string; children: ReactNode; action?: ReactNode; as?: 'h1' | 'h2' | 'h3' }) {
  return (
    <div className="wmsg">
      <div className="wmsg__head">
        <div className="wmsg__rain" aria-hidden>
          <Rain sha256={null} />
        </div>
        <Glitch as={as} text={title} className="wmsg__title" />
      </div>
      <p>{children}</p>
      {action}
    </div>
  )
}

export function WatchClosed({ as }: { as?: 'h1' | 'h2' | 'h3' }) {
  return (
    <WatchMessage as={as} title="Not yet" action={<Button href="/chain">Go to your chain</Button>}>
      Watch opens once every shared clip can be checked by a person. Your own clips are in your chain.
    </WatchMessage>
  )
}

export function WatchLoading() {
  return (
    <div className="wload" role="status">
      <div className="r-skeleton wload__media" />
      <div className="r-skeleton wload__line" />
      <div className="wload__row">
        <div className="r-skeleton" />
        <div className="r-skeleton" />
      </div>
      <span className="r-vh">Fetching clips</span>
    </div>
  )
}

export function WatchOffline({ onRetry, as }: { onRetry: () => void; as?: 'h1' | 'h2' | 'h3' }) {
  return (
    <WatchMessage
      as={as}
      title="No signal"
      action={
        <Button variant="second" onClick={onRetry}>
          Try again
        </Button>
      }
    >
      Watch needs a connection. Videos are never saved on this device.
    </WatchMessage>
  )
}
