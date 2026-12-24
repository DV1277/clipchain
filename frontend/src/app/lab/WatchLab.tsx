'use client'
// Watch and the share sheet in every state, with made-up clips. No server and
// no video: the stills are drawn here, and nothing shown is a real result.
import '@/block/app.css'
import '@/session/session.css'
import '@/share/share.css'
import '@/watch/watch.css'
import { useState } from 'react'
import type { FeedItem, Reveal, ShareStatus } from '@shared/watch.ts'
import { ShareChoose, ShareForm, ShareResult, ShareSent } from '@/share/ShareViews'
import { WatchClosed, WatchLoading, WatchOffline } from '@/watch/states'
import { WatchCard } from '@/watch/WatchCard'
import { Glitch } from '@/ui/Glitch'

const nothing = () => {}

const still = (a: string, b: string, w = 720, h = 1280) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><circle cx="${w * 0.62}" cy="${h * 0.3}" r="${w * 0.16}" fill="#e9fff4" opacity="0.85"/><path d="M0 ${h * 0.72}L${w * 0.3} ${h * 0.55}L${w * 0.55} ${h * 0.7}L${w * 0.8} ${h * 0.5}L${w} ${h * 0.66}V${h}H0z" fill="#030305" opacity="0.7"/></svg>`,
  )}`

const item = (over: Partial<FeedItem> = {}): FeedItem => ({
  watchId: '00000000-0000-4000-8000-000000000001',
  videoUrl: '',
  posterUrl: still('#3a2a63', '#0b5c3c'),
  title: 'Waterspout forming off the pier',
  handle: 'tidewatcher',
  place: 'North shore',
  category: 'Weather',
  flashes: false,
  isExample: false,
  credit: null,
  isOwn: false,
  reveal: null,
  ...over,
})

const reveal = (score: number, level: Reveal['level'], calls: Reveal['calls'], yourCall: Reveal['yourCall'] = 'rare'): Reveal => ({
  yourCall,
  clipId: '00000000-0000-4000-8000-000000000002',
  score,
  level,
  calls,
})

const CARDS: { label: string; item: FeedItem; reveal?: Reveal; own?: boolean; error?: string }[] = [
  { label: 'a clip', item: item() },
  { label: 'after a call, with the tally', item: item(), reveal: reveal(8.1, 'rare', { total: 14, rare: 9, seen: 5 }) },
  { label: 'after a call, before ten calls', item: item(), reveal: reveal(3.2, 'common', null, 'seen') },
  { label: 'after a call, the top level', item: item(), reveal: reveal(9.7, 'once_in_a_lifetime', { total: 31, rare: 30, seen: 1 }) },
  { label: 'flashing', item: item({ flashes: true, title: 'Lightning strikes the same mast twice', posterUrl: still('#1a1a24', '#9945ff') }) },
  {
    label: 'an example, wide',
    item: item({
      isExample: true,
      handle: null,
      place: null,
      title: 'An example clip with a long title that has to wrap onto a second line on a phone',
      credit: { author: 'A sample author', licence: 'CC0', sourceUrl: 'https://example.com/' },
      posterUrl: still('#0b5c3c', '#12121c', 1280, 720),
    }),
  },
  { label: 'your own clip', item: item({ isOwn: true }), own: true },
  { label: 'a call that failed', item: item(), error: 'Your call didn’t send. Check your signal and tap again.' },
]

const share = (state: ShareStatus['state'], over: Partial<ShareStatus> = {}): ShareStatus => ({
  clipId: '00000000-0000-4000-8000-000000000002',
  state,
  approved: false,
  underReview: false,
  title: 'Waterspout forming off the pier',
  place: null,
  reason: null,
  timedOut: false,
  requestedAt: '2026-01-01T00:00:00.000Z',
  liveAt: null,
  watchId: '00000000-0000-4000-8000-000000000001',
  ...over,
})

export const SHARES: Partial<Record<string, ShareStatus>> = {
  'scored-rare': share('asked'),
  'scored-paid': share('live'),
  'scored-once': share('refused', { reason: 'A person who has not agreed can be recognised.' }),
  'scored-common': share('taken_down'),
}

const chooses: { label: string; share: ShareStatus | null; canWatch?: boolean; open?: boolean }[] = [
  { label: 'never asked', share: null },
  { label: 'sharing closed', share: null, open: false },
  { label: 'not a scored clip', share: null, canWatch: false },
  { label: 'asked', share: share('asked') },
  { label: 'live', share: share('live') },
  { label: 'refused', share: share('refused', { reason: 'A person who has not agreed can be recognised.' }) },
  { label: 'taken down', share: share('taken_down') },
]

export default function WatchLab() {
  const [phone, setPhone] = useState(true)
  const card = (c: (typeof CARDS)[number]) => (
    <WatchCard
      item={c.item}
      reveal={c.reveal ?? null}
      active
      near
      still={false}
      muted
      onMuted={nothing}
      own={Boolean(c.own)}
      error={c.error}
      onCall={nothing}
      onNext={nothing}
    />
  )
  return (
    <section className="wlab">
      <Glitch text="Watch" />
      <button type="button" className="lab-switch" aria-pressed={!phone} onClick={() => setPhone((p) => !p)}>
        <i aria-hidden />
        Desktop size
      </button>
      <div className="wlab__row">
        {CARDS.map((c) => (
          <figure key={c.label} className={phone ? 'wlab__phone' : 'wlab__desk'}>
            <figcaption className="r-data">{c.label}</figcaption>
            <div className="wlab__frame">{card(c)}</div>
          </figure>
        ))}
        {[
          ['closed', <WatchClosed key="c" as="h3" />],
          ['loading', <WatchLoading key="l" />],
          ['offline', <WatchOffline key="o" as="h3" onRetry={nothing} />],
        ].map(([label, body]) => (
          <figure key={label as string} className={phone ? 'wlab__phone' : 'wlab__desk'}>
            <figcaption className="r-data">{label}</figcaption>
            <div className="wlab__frame">{body}</div>
          </figure>
        ))}
      </div>

      <Glitch text="Share" />
      <div className="lab-grid session">
        {chooses.map((c) => (
          <div className="lab-card" key={c.label}>
            <h3>Share: {c.label}</h3>
            <ShareChoose
              share={c.share}
              sharingOpen={c.open !== false}
              canWatch={c.canWatch !== false}
              signedIn
              busy={false}
              onResult={nothing}
              onWatch={nothing}
              onTakeDown={nothing}
            />
          </div>
        ))}
        <div className="lab-card">
          <h3>Send the result</h3>
          <ShareResult url="https://example.com/clip/sample" onNative={nothing} onBack={nothing} />
        </div>
        <div className="lab-card">
          <h3>Put it in Watch, first time</h3>
          <ShareForm title="Waterspout forming off the pier" needsHandle busy={false} onSend={nothing} onBack={nothing} />
        </div>
        <div className="lab-card">
          <h3>Put it in Watch, refused by the server</h3>
          <ShareForm title="Waterspout" needsHandle busy={false} error={{ field: 'handle', words: 'That handle is taken. Try another.' }} onSend={nothing} />
        </div>
        <div className="lab-card">
          <h3>Sent</h3>
          <ShareSent share={share('asked')} onDone={nothing} />
        </div>
      </div>
    </section>
  )
}
