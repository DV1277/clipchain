'use client'
// The one-time claim link, for a phone or a second screen where no wallet can
// connect. It opens /claim/[code] inside Phantom; this screen learns the rest
// by polling the clip.
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/ui/Button'
import { createHandoff } from './api'
import { isPhone, phantomBrowse } from './device'
import { Qr } from './Qr'
import { wordsFor } from './words'

export function HandoffView({ url, browse, phone, expired, onNew }: { url: string; browse: string; phone: boolean; expired: boolean; onNew: () => void }) {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  if (expired) {
    return (
      <div className="handoff">
        <p>That link has expired.</p>
        <Button wide variant="second" onClick={onNew}>
          Make a new link
        </Button>
      </div>
    )
  }
  return (
    <div className="handoff">
      {phone ? (
        <>
          <a className="r-btn r-btn--uv r-btn--wide" href={browse} target="_blank" rel="noopener">
            <span className="r-btn__face">Open in Phantom</span>
          </a>
          <p className="fine">Approve it there. This screen updates by itself.</p>
        </>
      ) : (
        <>
          <Qr value={browse} label="QR code that opens this claim in Phantom on your phone" />
          <p className="fine">Scan it with your phone’s camera. It opens in Phantom, and this screen updates by itself.</p>
        </>
      )}
      <button
        type="button"
        className="plainbtn plainbtn--quiet"
        onClick={() =>
          navigator.clipboard.writeText(url).then(
            () => setCopied('yes'),
            () => setCopied('no'),
          )
        }
      >
        {copied === 'yes' ? 'Link copied' : 'Copy the link'}
      </button>
      {copied === 'no' && <p className="fine handoff__url">{url}</p>}
      <p className="fine">Works once, for 10 minutes. It only says where this bounty goes.</p>
    </div>
  )
}

export function Handoff({ clipId }: { clipId: string }) {
  const link = useQuery({
    queryKey: ['handoff', clipId],
    queryFn: () => createHandoff(clipId),
    staleTime: Infinity,
    gcTime: 9 * 60_000,
    retry: false,
  })
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(timer)
  }, [])

  if (link.error) {
    return (
      <div className="handoff">
        <p className="note note--bad" role="alert">
          {wordsFor(link.error)}
        </p>
        <Button wide variant="second" onClick={() => void link.refetch()}>
          Try again
        </Button>
      </div>
    )
  }
  if (!link.data) return <div className="r-skeleton wbtn__skeleton" role="status" aria-label="Making your link" />
  return (
    <HandoffView
      url={link.data.url}
      browse={phantomBrowse(link.data.url)}
      phone={isPhone()}
      expired={now >= Date.parse(link.data.expiresAt)}
      onNew={() => void link.refetch()}
    />
  )
}
