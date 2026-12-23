'use client'
// The account screens in every state, with made-up answers. "Open the sign-in
// sheet" is the real one, so it needs the API running.
import '@/block/app.css'
import '@/session/session.css'
import '../(app)/chain/chain.css'
import { useState } from 'react'
import dynamic from 'next/dynamic'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ChainClip } from '@shared/account.ts'
import { sampleClip, type SampleName } from '@/block/samples'
import { ClaimView, type ClaimPhase } from '@/session/ClaimView'
import { openSignIn, useSheets, type SignInReason } from '@/session/entry'
import { HandoffView } from '@/session/Handoff'
import { WalletList } from '@/session/WalletList'
import { Button } from '@/ui/Button'
import { Glitch } from '@/ui/Glitch'
import { ChainBlock } from '../(app)/chain/ChainBlock'
import { ChainEmpty, Owed } from '../(app)/chain/ChainView'
import { SHARES } from './WatchLab'

const SignInSheet = dynamic(() => import('@/session/SignInSheet'), { ssr: false })

const nothing = () => {}

const CLAIMS: { label: string; phase: ClaimPhase; slow?: boolean; words?: string }[] = [
  { label: 'ready to send', phase: 'ask' },
  { label: 'sending', phase: 'sending' },
  { label: 'waiting, after 45 seconds', phase: 'waiting', slow: true },
  { label: 'done, first payout', phase: 'done' },
  { label: 'failed', phase: 'failed' },
  { label: 'failed, daily cap', phase: 'failed', words: 'Today’s bounties are all sent, so nothing was sent to you. Try again tomorrow.' },
  { label: 'no answer', phase: 'lost' },
]

const chainClip = (name: SampleName) => ({ ...sampleClip(name), titleSource: null }) as unknown as ChainClip
const BLOCKS: SampleName[] = ['scored-rare', 'scored-paid', 'scored-once', 'scored-common', 'review-conflict', 'duplicate', 'unscorable', 'error']

const ICON = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="%23030305"/></svg>'
const WALLETS = ['Phantom', 'Solflare'].map((name) => ({ name, icon: ICON, handle: {} as never }))

export default function AccountLab() {
  const [client] = useState(() => new QueryClient())
  const asked = useSheets((s) => s.signIn !== null)
  return (
    <QueryClientProvider client={client}>
      <section className="alab">
        <Glitch text="Sign in and claim" />
        <div className="lab-grid">
          <div className="lab-card">
            <h3>Sign-in sheet</h3>
            {(
              [
                ['signin', 'Sign in'],
                ['lock', 'Lock it in'],
                ['claim', 'Sign in to claim'],
              ] as [SignInReason, string][]
            ).map(([reason, label]) => (
              <Button key={reason} variant="second" onClick={() => openSignIn(reason)}>
                {label}
              </Button>
            ))}
          </div>
          <div className="lab-card">
            <h3>Wallets found</h3>
            <div className="stack">
              <WalletList wallets={WALLETS} onPick={nothing} lastName="Phantom" />
              <WalletList wallets={WALLETS} busy="Solflare" locked onPick={nothing} />
              <p className="note">Cancelled. Try again when you’re ready.</p>
            </div>
          </div>
          <div className="lab-card">
            <h3>Claim link, on a computer</h3>
            <HandoffView url="https://example.com/claim/sample" browse="https://example.com/claim/sample" phone={false} expired={false} onNew={nothing} />
          </div>
          <div className="lab-card">
            <h3>Claim link, on a phone, and expired</h3>
            <HandoffView url="https://example.com/claim/sample" browse="https://example.com/claim/sample" phone expired={false} onNew={nothing} />
            <HandoffView url="" browse="" phone expired onNew={nothing} />
          </div>
          {CLAIMS.map((c) => (
            <div className="lab-card" key={c.label}>
              <h3>Claim: {c.label}</h3>
              <ClaimView
                phase={c.phase}
                sol={0.064}
                address="7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU"
                slow={c.slow}
                words={c.words}
                explorerUrl={c.phase === 'done' ? 'https://explorer.solana.com/?cluster=devnet' : null}
                fresh
                firstPayout
                onSend={nothing}
                onChange={nothing}
                onCheck={nothing}
                onClose={nothing}
              />
            </div>
          ))}
        </div>

        <Glitch text="Your chain" />
        <ul className="chain__grid">
          {BLOCKS.map((name) => (
            <ChainBlock key={name} clip={chainClip(name)} still={null} share={SHARES[name]} onShare={nothing} onRename={nothing} onDelete={nothing} />
          ))}
        </ul>
        <Owed count={2} sol={0.128} onClaim={nothing} />
        <ChainEmpty />
        {asked && <SignInSheet />}
      </section>
    </QueryClientProvider>
  )
}
