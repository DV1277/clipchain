'use client'
// The one-time link, opened inside a wallet's own browser. It signs nobody in:
// the wallet signs a message naming the clip and the amount, and is paid.
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, WarningCircle } from '@phosphor-icons/react'
import { levelOf } from '@/block/copy'
import { HashFace } from '@/block/Face'
import { Button } from '@/ui/Button'
import { formatSol } from '@/lib/text'
import { ApiError, getClip } from '@/score/api'
import { claimHandoff, getHandoff } from '@/session/api'
import type { ClaimResponse } from '@shared/account.ts'
import { ChainSnap } from '@/session/ChainSnap'
import { isPhone, phantomBrowse, solflareBrowse } from '@/session/device'
import { wasCancelled } from '@/session/walletActions'
import { WalletList } from '@/session/WalletList'
import { useWallets, type FoundWallet } from '@/session/wallet/useWallets'
import { CANCELLED, wordsFor } from '@/session/words'
import '@/session/session.css'

const DEAD = ['handoff_not_found', 'handoff_expired', 'handoff_used']

export function ClaimLink({ code }: { code: string }) {
  const wallets = useWallets()
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null)
  const [sent, setSent] = useState(false)
  // What the claim request itself answered, in case the clip's own polling lags.
  const [answered, setAnswered] = useState<ClaimResponse['claim'] | null>(null)

  const link = useQuery({ queryKey: ['claim-link', code], queryFn: () => getHandoff(code), retry: false, staleTime: Infinity, gcTime: 0 })
  const clipId = link.data?.clip.id
  // The public view of the clip: its fingerprint for the face, and the claim.
  const clip = useQuery({
    queryKey: ['clip', clipId],
    queryFn: () => getClip(clipId!),
    enabled: Boolean(clipId),
    refetchInterval: (q) => (sent && q.state.data?.claim?.status !== 'confirmed' ? 1500 : false),
  })

  const polled = clip.data?.claim ?? null
  const claim = sent ? (polled?.status === 'confirmed' || polled?.status === 'failed' ? polled : answered ?? polled) : null
  const done = claim?.status === 'confirmed'
  const failed = claim?.status === 'failed'

  // Seconds are not shown; they only decide what to say when nothing comes back.
  const [late, setLate] = useState<'no' | 'slow' | 'lost'>('no')
  const seen = Boolean(claim)
  useEffect(() => {
    if (!sent || done || failed) return
    // A claim on the clip means it was taken: only slow. None at all: the answer was lost.
    const timer = setTimeout(() => setLate(seen ? 'slow' : 'lost'), seen ? 45_000 : 15_000)
    return () => clearTimeout(timer)
  }, [sent, seen, done, failed])

  const pick = async (wallet: FoundWallet) => {
    setBusy(wallet.name)
    setNote(null)
    try {
      const standard = await import('@/session/wallet/standard')
      const signed = await standard.signText(wallet.handle, link.data!.message)
      setBusy('sending')
      const { claim: first } = await claimHandoff(code, signed)
      setAnswered(first)
      setSent(true)
    } catch (err) {
      if (await wasCancelled(err)) setNote({ text: CANCELLED, bad: false })
      // No answer, or a proxy that gave up: only the clip knows whether it went.
      else if (err instanceof ApiError && err.code !== 'payout_unavailable' && (err.status === 0 || err.status >= 500)) setSent(true)
      else setNote({ text: wordsFor(err), bad: true })
    }
    setBusy(null)
  }

  if (link.error) {
    const dead = link.error instanceof ApiError && DEAD.includes(link.error.code)
    return (
      <div className="plain">
        <h1 className="r-big">{dead ? 'Link used up' : 'No answer'}</h1>
        <p role="alert">{wordsFor(link.error)}</p>
        {!dead && <Button onClick={() => void link.refetch()}>Try again</Button>}
      </div>
    )
  }
  if (!link.data) {
    return (
      <div className="plain" role="status">
        <div className="r-skeleton plain__skeleton" />
        <p>Opening your link</p>
      </div>
    )
  }

  const { sol, clip: summary } = link.data
  const level = summary.score === null ? null : levelOf(summary.score)
  const noWallets = wallets !== null && wallets.length === 0

  return (
    <div className="claimlink">
      <div className="claimlink__face">
        <HashFace sha256={clip.data?.sha256 ?? null} />
      </div>
      <p className="claimlink__title">{summary.title ?? 'Your clip'}</p>
      {level && (
        <p className="fine">
          Scored {summary.score!.toFixed(1)} out of 10. {level.label}.
        </p>
      )}
      <h1 className="r-big">{done ? 'Sent' : `${formatSol(sol)} SOL`}</h1>

      {done ? (
        <div className="stack">
          <p className="ask">{formatSol(sol)} test SOL is in your wallet. No cash value.</p>
          <ChainSnap />
          <p>Go back to the other screen. It updates by itself.</p>
          {claim.explorerUrl && (
            <a className="txlink" href={claim.explorerUrl} target="_blank" rel="noopener noreferrer">
              See the transaction <ArrowUpRight size={16} weight="bold" aria-hidden />
              <span className="r-vh"> (opens in a new tab)</span>
            </a>
          )}
        </div>
      ) : failed ? (
        <p className="ask ask--bad" role="alert">
          <WarningCircle size={24} weight="bold" aria-hidden />
          It didn’t go through. Nothing was sent. Make a new link on the other screen.
        </p>
      ) : sent ? (
        <div className="stack" role="status">
          {late === 'lost' && !seen ? (
            <p className="ask">Lost contact while sending. Check the other screen. If it still says unclaimed, make a new link there.</p>
          ) : (
            <>
              <p className="ask">Waiting for Solana to confirm</p>
              {late === 'slow' && <p>Taking longer than usual. You can leave, we’ll keep checking.</p>}
            </>
          )}
        </div>
      ) : (
        <div className="stack">
          <p className="fine">
            Test SOL with no cash value. Network fee: paid by Clipchain. You’ll sign a message naming this clip and amount. It costs nothing and can’t move
            your funds.
          </p>
          <div role="status">{note && <p className={note.bad ? 'note note--bad' : 'note'}>{note.text}</p>}</div>
          {busy === 'sending' ? (
            <p className="ask" role="status">
              Sending
            </p>
          ) : noWallets ? (
            <>
              <p>No wallet in this browser. Open this link inside your wallet.</p>
              {isPhone() ? (
                <>
                  <a className="r-btn r-btn--main r-btn--wide" href={phantomBrowse(window.location.href)}>
                    <span className="r-btn__face">Open in Phantom</span>
                  </a>
                  <a className="r-btn r-btn--quiet r-btn--wide" href={solflareBrowse(window.location.href)}>
                    <span className="r-btn__face">Open in Solflare</span>
                  </a>
                </>
              ) : (
                <p className="fine">On this computer, install a Solana wallet extension, then reload.</p>
              )}
            </>
          ) : (
            <>
              <p className="ask">Which wallet should get it?</p>
              <WalletList wallets={wallets} busy={busy} locked={Boolean(busy)} onPick={pick} />
            </>
          )}
        </div>
      )}
    </div>
  )
}
