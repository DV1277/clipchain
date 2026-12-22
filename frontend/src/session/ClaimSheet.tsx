'use client'
// The claim sheet. Signed out or temporary, it is the sign-in sheet with the
// one-time link beside it. Signed in, it sends the bounty to a wallet already
// proven to be theirs, with no second signature.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { FlowClip } from '@shared/flow.ts'
import { Button } from '@/ui/Button'
import { Sheet } from '@/ui/Sheet'
import { getClip } from '@/score/api'
import { getChain } from './api'
import { sendClaim, useAttempts } from './claiming'
import { ClaimView, type ClaimPhase } from './ClaimView'
import { isIOS, PHANTOM_DOWNLOAD, shortAddress } from './device'
import { closeClaim, useSheets } from './entry'
import { AddWallets } from './AddWallets'
import { Handoff } from './Handoff'
import { useMe } from './me'
import { SignIn } from './SignIn'
import { wordsFor } from './words'
import './session.css'

const SLOW_MS = 45_000

/** With no wallet here: the link for a phone, and where to get one. */
function NoWallet({ clipId }: { clipId: string }) {
  return (
    <>
      <Handoff clipId={clipId} />
      {!isIOS() && (
        <a className="r-btn r-btn--second r-btn--wide" href={PHANTOM_DOWNLOAD} target="_blank" rel="noopener noreferrer">
          <span className="r-btn__face">Get Phantom</span>
        </a>
      )}
    </>
  )
}

function Claim({ clipId, onTitle }: { clipId: string; onTitle: (title: string) => void }) {
  const client = useQueryClient()
  const me = useMe()
  const attempt = useAttempts((s) => s[clipId])
  const wallets = me.data?.wallets ?? []
  const [chosen, setChosen] = useState<string | null>(null)
  const [changing, setChanging] = useState(false)

  const query = useQuery({
    queryKey: ['clip', clipId],
    queryFn: () => getClip(clipId),
    // Watching for this tab's claim, or for one made from the phone.
    refetchInterval: (q) => {
      const claim = q.state.data?.claim
      if (claim?.status === 'confirmed') return false
      if (attempt?.state === 'sending' || claim?.status === 'pending') return 1500
      return wallets.length === 0 ? 3000 : false
    },
  })
  const clip: FlowClip | undefined = query.data
  const claim = clip?.claim ?? null

  let phase: ClaimPhase = 'ask'
  if (claim?.status === 'confirmed') phase = 'done'
  else if (claim?.status === 'pending') phase = 'waiting'
  else if (attempt?.state === 'sending') phase = 'sending'
  else if (claim?.status === 'failed' || attempt?.state === 'refused') phase = 'failed'
  else if (attempt?.state === 'unknown') phase = 'lost'
  const going = phase === 'sending' || phase === 'waiting'

  // Done celebrates only if this sheet saw it happen.
  const sawUnpaid = useRef(false)
  if (clip && phase !== 'done') sawUnpaid.current = true

  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!going) return setSlow(false)
    const timer = setTimeout(() => setSlow(true), Math.max(0, (attempt?.startedAt ?? Date.now()) + SLOW_MS - Date.now()))
    return () => clearTimeout(timer)
  }, [going, attempt?.startedAt])

  // Is this the first bounty this account has been paid?
  const paid = useQuery({
    queryKey: ['chain', 'paid'],
    queryFn: () => getChain('all', null, 50),
    enabled: phase === 'done',
    staleTime: 0,
    select: (page) => page.clips.every((c) => c.id === clipId || c.claim?.status !== 'confirmed'),
  })

  useEffect(() => {
    if (phase === 'done') void client.invalidateQueries({ queryKey: ['chain'] })
  }, [phase, client])

  // A link that has been used is no use to show again.
  const hasClaim = Boolean(claim)
  useEffect(() => {
    if (hasClaim) client.removeQueries({ queryKey: ['handoff', clipId] })
  }, [hasClaim, clipId, client])

  const needsWallet = me.data !== undefined && wallets.length === 0 && phase === 'ask'
  useEffect(() => {
    onTitle(needsWallet ? 'Where should we send it?' : phase === 'done' ? 'Sent' : phase === 'failed' || phase === 'lost' ? 'Not sent yet' : 'Claim it')
  }, [needsWallet, phase, onTitle])

  if (!clip || !me.data) {
    if (query.error) {
      return (
        <div className="stack">
          <p className="note note--bad" role="alert">
            {wordsFor(query.error)}
          </p>
          <Button wide onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      )
    }
    return <div className="r-skeleton sheetskel" role="status" aria-label="Fetching your bounty" />
  }

  const sol = claim?.sol ?? clip.payout?.sol ?? 0
  const address = claim?.walletAddress ?? chosen ?? wallets.find((w) => w.isPrimary)?.address ?? wallets[0]?.address ?? null

  if (needsWallet) {
    return (
      <div className="stack">
        <p className="fine">
          {sol} test SOL is waiting. It’s test money with no cash value.
        </p>
        <AddWallets onAdded={setChosen} none={() => <NoWallet clipId={clipId} />} />
        <Button wide variant="quiet" onClick={closeClaim}>
          Decide later
        </Button>
        <p className="fine center">Your bounty will wait.</p>
      </div>
    )
  }

  // Claimed by link and it failed: with no wallet on the account, only another
  // link (or a wallet added here) can try again.
  if (phase === 'failed' && wallets.length === 0) {
    return (
      <div className="stack">
        <p className="note note--bad" role="alert">
          {attempt?.words ?? 'It didn’t go through. Nothing was sent.'}
        </p>
        {me.data.user.isTemporary ? (
          <Handoff clipId={clipId} />
        ) : (
          <AddWallets onAdded={setChosen} none={() => <NoWallet clipId={clipId} />} />
        )}
        <Button wide variant="quiet" onClick={closeClaim}>
          Not now
        </Button>
      </div>
    )
  }

  return (
    <ClaimView
      phase={phase}
      sol={sol}
      address={address}
      slow={slow}
      words={attempt?.words}
      explorerUrl={claim?.explorerUrl}
      fresh={sawUnpaid.current}
      firstPayout={paid.data === true}
      changing={changing}
      onSend={() => address && void sendClaim(client, clipId, address)}
      onChange={() => setChanging((c) => !c)}
      onCheck={() => {
        void query.refetch().then(({ data }) => {
          // Nothing on the clip after a fresh look: nothing was sent.
          if (data && !data.claim) useAttempts.setState({ [clipId]: { startedAt: Date.now(), state: 'refused' } })
        })
      }}
      onClose={closeClaim}
    >
      {changing && (
        <div className="stack change">
          {wallets.length > 1 && (
            <fieldset className="choose">
              <legend>Pay to</legend>
              {wallets.map((w) => (
                <label key={w.address}>
                  <input type="radio" name="wallet" checked={w.address === address} onChange={() => setChosen(w.address)} />
                  <span className="r-data">{shortAddress(w.address)}</span>
                  {w.isPrimary && <span className="fine">Main</span>}
                </label>
              ))}
            </fieldset>
          )}
          <p className="fine">Add another wallet. Pick it in your wallet app first.</p>
          <AddWallets
            onAdded={(next) => {
              setChosen(next)
              setChanging(false)
            }}
          />
        </div>
      )}
    </ClaimView>
  )
}

function Body({ clipId, open }: { clipId: string; open: boolean }) {
  const me = useMe()
  const [title, setTitle] = useState('Claim it')
  const [gate, setGate] = useState<'signin' | 'claim' | null>(null)

  const { isFetchedAfterMount, data, refetch } = me
  useEffect(() => {
    void refetch()
  }, [refetch])
  // Decided once, from a fresh answer, so the passkey offer is not pulled away
  // the moment the sign-in lands.
  useEffect(() => {
    if (gate === null && isFetchedAfterMount && data !== undefined) setGate(data && !data.user.isTemporary ? 'claim' : 'signin')
  }, [gate, isFetchedAfterMount, data])

  const signedIn = useCallback(() => setGate('claim'), [])

  // The button that opened this is often gone once it is claimed. Then the focus
  // goes to the block's heading rather than nowhere.
  const wasOpen = useRef(false)
  useEffect(() => {
    if (open) {
      wasOpen.current = true
      return
    }
    if (!wasOpen.current) return
    const timer = setTimeout(() => {
      if (document.activeElement === document.body) document.querySelector<HTMLElement>('main h1[tabindex]')?.focus({ preventScroll: true })
    }, 500)
    return () => clearTimeout(timer)
  }, [open])

  return (
    <Sheet open={open} onOpenChange={(next) => !next && closeClaim()} title={title}>
      <div className="session">
        {gate === 'signin' ? (
          <>
            <SignIn reason="claim" clipId={clipId} onTitle={setTitle} onDone={signedIn} />
            <ClaimedElsewhere clipId={clipId} onClaimed={signedIn} />
            <button type="button" className="plainbtn plainbtn--quiet session__close" onClick={closeClaim}>
              Close
            </button>
          </>
        ) : gate === 'claim' ? (
          <Claim clipId={clipId} onTitle={setTitle} />
        ) : me.error ? (
          <p className="note note--bad" role="alert">
            {wordsFor(me.error)}
          </p>
        ) : (
          <div className="r-skeleton sheetskel" role="status" aria-label="One moment" />
        )}
      </div>
    </Sheet>
  )
}

/** While signed out, the phone may claim through the link: then show how it went. */
function ClaimedElsewhere({ clipId, onClaimed }: { clipId: string; onClaimed: () => void }) {
  const query = useQuery({ queryKey: ['clip', clipId], queryFn: () => getClip(clipId), refetchInterval: 3000 })
  const claimed = query.data?.claim && query.data.claim.status !== 'failed'
  useEffect(() => {
    if (claimed) onClaimed()
  }, [claimed, onClaimed])
  return null
}

export default function ClaimSheet() {
  const claim = useSheets((s) => s.claim)
  const open = useSheets((s) => s.claimOpen)
  return claim ? <Body key={claim.key} clipId={claim.clipId} open={open} /> : null
}
