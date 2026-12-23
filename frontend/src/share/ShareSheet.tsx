'use client'
// The share sheet: send the result (never the video), or ask to put the clip in Watch.
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/ui/Button'
import { Sheet } from '@/ui/Sheet'
import { ApiError } from '@/score/api'
import { openSignIn } from '@/session/entry'
import { useMe } from '@/session/me'
import { useWatchConfig } from '@/watch/config'
import { askShare, takeDown, useClipShare, useKeepShare } from './api'
import { ShareChoose, ShareForm, ShareResult, ShareSent, type FormError } from './ShareViews'
import { closeShare, openShare, useShare, type ShareSubject } from './store'
import { shareError } from './words'
import '@/session/session.css'
import './share.css'

type View = 'choose' | 'result' | 'form' | 'sent'

const TITLES: Record<View, string> = { choose: 'Share', result: 'Send the result', form: 'Put it in Watch', sent: 'Put it in Watch' }

function Body({ clip, view, setView }: { clip: ShareSubject; view: View; setView: (view: View) => void }) {
  const client = useQueryClient()
  const me = useMe()
  const config = useWatchConfig()
  const query = useClipShare(clip.id, true)
  const keep = useKeepShare()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<FormError | null>(null)
  const signedIn = Boolean(me.data && !me.data.user.isTemporary)
  const url = `${window.location.origin}/clip/${clip.id}`
  const native =
    typeof navigator.share === 'function'
      ? () => void navigator.share({ title: clip.title, url }).catch(() => {}) // closing it is not an error
      : null

  if (view === 'result') return <ShareResult url={url} onNative={native} onBack={() => setView('choose')} />

  if (query.isPending) return <div className="r-skeleton sheetskel" role="status" aria-label="Fetching" />
  if (!query.data) {
    return (
      <div className="stack">
        <p className="note note--bad" role="alert">
          {shareError(query.error)}
        </p>
        <Button wide onClick={() => void query.refetch()}>
          Try again
        </Button>
        <Button wide variant="second" onClick={() => setView('result')}>
          Send the result
        </Button>
      </div>
    )
  }
  const { share, handle } = query.data

  const signInFirst = () => {
    closeShare()
    openSignIn('signin', {
      onDone: () => {
        void client.invalidateQueries({ queryKey: ['share', clip.id] })
        openShare(clip)
      },
    })
  }

  if (view === 'sent' && share) return <ShareSent share={share} onDone={closeShare} />

  if (view === 'form') {
    return (
      <ShareForm
        title={share?.title ?? clip.title}
        needsHandle={!handle}
        busy={busy}
        error={error}
        onBack={() => (setError(null), setView('choose'))}
        onSend={async (body) => {
          setBusy(true)
          setError(null)
          try {
            await keep(clip.id, await askShare(clip.id, body))
            setView('sent')
          } catch (err) {
            const code = err instanceof ApiError ? err.code : ''
            if (code === 'sign_in_required' || code === 'not_signed_in') return signInFirst()
            if (code === 'already_shared') {
              await query.refetch()
              return setView('choose')
            }
            if (code === 'handle_required') await query.refetch()
            const field = code.startsWith('handle_') ? 'handle' : code === 'confirm_required' ? 'ticks' : 'form'
            setError({ field, words: code === 'handle_required' ? 'Choose a handle first.' : shareError(err) })
          } finally {
            setBusy(false)
          }
        }}
      />
    )
  }

  return (
    <ShareChoose
      share={share}
      sharingOpen={config.sharingOpen}
      canWatch={clip.canWatch}
      signedIn={signedIn}
      busy={busy}
      error={error?.words}
      onResult={() => setView('result')}
      onWatch={() => (signedIn ? (setError(null), setView('form')) : signInFirst())}
      onTakeDown={async () => {
        setBusy(true)
        setError(null)
        try {
          await keep(clip.id, await takeDown(clip.id))
        } catch (err) {
          setError({ field: 'form', words: shareError(err) })
        } finally {
          setBusy(false)
        }
      }}
    />
  )
}

function Ask({ clip, open }: { clip: ShareSubject; open: boolean }) {
  const [view, setView] = useState<View>('choose')
  return (
    <Sheet open={open} onOpenChange={(next) => !next && closeShare()} title={TITLES[view]}>
      <div className="session">
        <Body clip={clip} view={view} setView={setView} />
        <button type="button" className="plainbtn plainbtn--quiet session__close" onClick={closeShare}>
          Close
        </button>
      </div>
    </Sheet>
  )
}

export default function ShareSheet() {
  const { clip, open, key } = useShare()
  return clip ? <Ask key={key} clip={clip} open={open} /> : null
}
