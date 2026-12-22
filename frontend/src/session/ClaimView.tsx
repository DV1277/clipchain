'use client'
// The claim sheet's steps, drawn from what they are told. ClaimSheet decides
// which step; the lab shows each one.
import { ReactNode } from 'react'
import { ArrowUpRight, WarningCircle } from '@phosphor-icons/react'
import { Button } from '@/ui/Button'
import { formatSol } from '@/lib/text'
import { ChainSnap } from './ChainSnap'
import { ClaimButton } from './ClaimButton'
import { shortAddress } from './device'

export type ClaimPhase = 'ask' | 'sending' | 'waiting' | 'done' | 'failed' | 'lost'

interface Props {
  phase: ClaimPhase
  sol: number
  address: string | null
  /** More than 45 seconds without an answer. */
  slow?: boolean
  /** Why it failed, when there is more to say than "it didn't go through". */
  words?: string | null
  explorerUrl?: string | null
  /** The confirmation happened while this sheet watched, so it may celebrate. */
  fresh?: boolean
  firstPayout?: boolean
  changing?: boolean
  onSend: () => void
  onChange?: () => void
  onCheck: () => void
  onClose: () => void
  /** The list shown under Change. */
  children?: ReactNode
}

export function ClaimView({ phase, sol, address, slow, words, explorerUrl, fresh, firstPayout, changing, onSend, onChange, onCheck, onClose, children }: Props) {
  const amount = formatSol(sol)
  const going = phase === 'sending' || phase === 'waiting'
  const status = phase === 'sending' ? 'Sending' : phase === 'waiting' ? 'Waiting for Solana to confirm' : phase === 'done' ? 'Sent' : ''

  return (
    <div className="stack">
      {(phase === 'ask' || going) && (
        <>
          <p className="ask">
            {phase === 'ask' ? 'Send' : 'Sending'} {amount}{' '}SOL to your wallet{phase === 'ask' ? '?' : '.'}
          </p>
          <dl className="rows r-data">
            <dt>Wallet</dt>
            <dd>
              {address ? shortAddress(address) : 'The wallet that signed'}
              {onChange && phase === 'ask' && (
                <button type="button" className="plainbtn" aria-expanded={changing} onClick={onChange}>
                  Change<span className="r-vh"> wallet</span>
                </button>
              )}
            </dd>
            <dt>Network fee</dt>
            <dd>Paid by Clipchain</dd>
            <dt>Cash value</dt>
            <dd>None, it’s test money</dd>
          </dl>
          {phase === 'ask' && children}
        </>
      )}

      {phase === 'done' && (
        <p className="ask" tabIndex={-1}>
          {amount}{' '}test SOL is {address ? <>in <span className="nowrap">{shortAddress(address)}</span></> : 'on its way to you'}. No cash value.
        </p>
      )}
      {(phase === 'failed' || phase === 'lost') && (
        <p className="ask ask--bad" role="alert">
          <WarningCircle size={24} weight="bold" aria-hidden />
          {phase === 'lost' ? 'Lost contact while sending. Check whether it went through.' : (words ?? 'It didn’t go through. Nothing was sent.')}
        </p>
      )}

      {(phase === 'ask' || going || phase === 'done') && (
        <ClaimButton key="claim" state={phase === 'ask' ? 'ready' : going ? 'busy' : 'done'} onConfirm={onSend}>
          {phase === 'done' ? 'Sent' : going ? (phase === 'sending' ? 'Sending' : 'Confirming') : 'Send it'}
        </ClaimButton>
      )}
      {phase === 'done' && <ChainSnap still={!fresh} />}

      {/* The button already says "Sent" to the eye. */}
      <p className={phase === 'done' ? 'r-vh' : 'fine center'} role="status">
        {phase === 'ask' ? '' : status}
        {going && slow && <span className="slow">Taking longer than usual. You can leave, we’ll keep checking.</span>}
      </p>
      {phase === 'ask' && <p className="fine center">Press and hold to send.</p>}

      {phase === 'done' && explorerUrl && (
        <a className="txlink" href={explorerUrl} target="_blank" rel="noopener noreferrer">
          See the transaction <ArrowUpRight size={16} weight="bold" aria-hidden />
          <span className="r-vh"> (opens in a new tab)</span>
        </a>
      )}
      {phase === 'done' && firstPayout && (
        <details className="more">
          <summary>How to see test SOL in Phantom</summary>
          <ol>
            <li>Open Phantom, then Settings.</li>
            <li>Tap Developer Settings and turn on Testnet Mode.</li>
            <li>Choose Solana Devnet. Your test SOL is there.</li>
            <li>Turn Testnet Mode off to see your usual balance again.</li>
          </ol>
        </details>
      )}

      {phase === 'failed' && (
        <Button wide onClick={onSend}>
          Try again
        </Button>
      )}
      {phase === 'lost' && (
        <Button wide onClick={onCheck}>
          Check again
        </Button>
      )}
      <Button wide variant="quiet" onClick={onClose}>
        {phase === 'ask' || phase === 'failed' ? 'Not now' : 'Close'}
      </Button>
    </div>
  )
}
