'use client'
import { useEffect, useState } from 'react'
import bs58 from 'bs58'
import { useWallet } from '@solana/wallet-adapter-react'
import { ApiError, Claim, Clip, getChallenge, postClaim } from '@/lib/api'
import WalletPicker, { DevnetHelp } from '@/components/WalletPicker'
import { Button, ExternalLink, Notice, Spinner } from '@/components/ui'
import { errorText, formatSol, isUserRejection, shortAddress } from '@/lib/text'

type Phase = 'idle' | 'preparing' | 'signing' | 'sending'

const PHASE_LABEL: Record<Phase, string> = {
  idle: '',
  preparing: 'Preparing the claim',
  signing: 'Approve in your wallet',
  sending: 'Sending the payout',
}

function PaidReceipt({ claim }: { claim: Claim }) {
  const [slow, setSlow] = useState(false)
  const pending = claim.status === 'pending'
  useEffect(() => {
    if (!pending) return
    const timer = setTimeout(() => setSlow(true), 45_000)
    return () => clearTimeout(timer)
  }, [pending])

  return (
    <div aria-live="polite" className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        {pending ? (
          <span className="text-cyan">
            <Spinner />
          </span>
        ) : (
          <svg width="44" height="44" viewBox="0 0 80 80" fill="none" aria-hidden className="shrink-0">
            <circle cx="40" cy="40" r="34" stroke="#86c74a" strokeWidth="4" />
            <path
              d="M24 40L35 52L56 28"
              stroke="#86c74a"
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ strokeDasharray: 50, strokeDashoffset: 50, animation: 'checkmark-draw 0.5s ease-out forwards' }}
            />
          </svg>
        )}
        <div>
          <p className="text-lg font-semibold text-white">{pending ? 'Payout sent, waiting for Solana' : 'Payout confirmed'}</p>
          <p className="text-soft">
            {formatSol(claim.sol)} devnet SOL to <span className="font-mono">{shortAddress(claim.walletAddress)}</span>
          </p>
        </div>
      </div>
      {slow && pending && (
        <p className="text-soft">
          This is taking longer than usual. You can leave; this receipt will show the result when you come back.
        </p>
      )}
      {claim.explorerUrl ? (
        <ExternalLink
          href={claim.explorerUrl}
          className="inline-flex min-h-12 items-center justify-center rounded-xl border border-cyan/40 px-5 py-3 text-center font-semibold text-cyan transition hover:border-cyan hover:bg-cyan/5"
        >
          See the transaction on Solana Explorer
        </ExternalLink>
      ) : (
        claim.signature && <p className="break-all text-soft">Transaction: {claim.signature}</p>
      )}
      {!pending && <DevnetHelp />}
    </div>
  )
}

export default function ClaimPanel({
  clip,
  submittedBy,
  onClaim,
  onStale,
}: {
  clip: Clip
  /** The submitting wallet, when this browser knows it. */
  submittedBy?: string | null
  onClaim: (claim: Claim) => void
  /** The server knows something this page does not, so load the clip again. */
  onStale: () => void
}) {
  const { publicKey, signMessage, disconnect } = useWallet()
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(!!submittedBy)

  if (clip.claim && clip.claim.status !== 'failed') return <PaidReceipt claim={clip.claim} />
  if (!clip.payout?.eligible) return null

  const address = publicKey?.toBase58() ?? null
  const wrongWallet = !!submittedBy && !!address && submittedBy !== address

  const claim = async () => {
    if (!address) return
    if (!signMessage) {
      return setError('This wallet cannot sign messages, which is how you prove the clip is yours. Try Phantom or Solflare.')
    }
    setError(null)
    setPhase('preparing')
    try {
      const challenge = await getChallenge(clip.id, address)
      setPhase('signing')
      let signature: Uint8Array
      try {
        signature = await signMessage(new TextEncoder().encode(challenge.message))
      } catch (err) {
        setError(
          isUserRejection(err)
            ? 'You cancelled the signature, so nothing was claimed. You can try again whenever you like.'
            : 'Your wallet could not sign the message. Unlock it and try again.'
        )
        return
      }
      setPhase('sending')
      // The server answers only once Solana confirms, up to 30 seconds later.
      // Loading the clip meanwhile shows the pending payout and its link.
      const peek = setTimeout(onStale, 3000)
      const result = await postClaim({
        clipId: clip.id,
        walletAddress: address,
        nonce: challenge.nonce,
        signature: bs58.encode(signature),
      }).finally(() => clearTimeout(peek))
      onClaim(result.claim)
    } catch (err) {
      setError(errorText(err))
      // If the answer got lost on the way, the payout may still have been sent.
      if (err instanceof ApiError && ['already_claimed', 'unreachable'].includes(err.code)) onStale()
    } finally {
      setPhase('idle')
    }
  }

  const amount = formatSol(clip.payout.sol)
  const action = clip.claim?.status === 'failed' ? 'Try again' : `Claim ${amount} devnet SOL`

  return (
    <div className="flex flex-col gap-4">
      {clip.claim?.status === 'failed' && (
        <Notice tone="warn">The last payout attempt did not go through on Solana. Nothing was paid. Try again, and your wallet will ask for a new signature.</Notice>
      )}

      {!open ? (
        <>
          <Button onClick={() => setOpen(true)}>{action}</Button>
          <p className="text-sm text-mute">Only the wallet that submitted this clip can claim.</p>
        </>
      ) : !address ? (
        <>
          <p className="text-soft">Connect the wallet you used when you submitted this clip.</p>
          <WalletPicker />
        </>
      ) : (
        <>
          {wrongWallet ? (
            <Notice tone="warn" title="Different wallet">
              You submitted this clip with <span className="font-mono">{shortAddress(submittedBy!)}</span>, but{' '}
              <span className="font-mono">{shortAddress(address)}</span> is connected. Switch back to claim.
            </Notice>
          ) : (
            <>
              <Button onClick={claim} disabled={phase !== 'idle'}>
                {phase === 'idle' ? (
                  action
                ) : (
                  <>
                    <Spinner /> {PHASE_LABEL[phase]}
                  </>
                )}
              </Button>
              <p className="leading-relaxed text-soft">
                Your wallet will ask you to sign a message. That proves the clip is yours. It is free, and it does not
                let Clipchain move anything out of your wallet.
              </p>
            </>
          )}
          <button
            type="button"
            className="min-h-11 self-start text-cyan underline underline-offset-4"
            disabled={phase !== 'idle'}
            onClick={() => disconnect().catch(() => {})}
          >
            Use a different wallet
          </button>
        </>
      )}
      <p className="sr-only" aria-live="polite">
        {PHASE_LABEL[phase]}
      </p>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  )
}
