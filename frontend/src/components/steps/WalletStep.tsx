'use client'
import { useWallet } from '@solana/wallet-adapter-react'
import WalletPicker, { DevnetHelp } from '@/components/WalletPicker'
import { Button, Panel, StepHeader } from '@/components/ui'
import { shortAddress } from '@/lib/text'

export default function WalletStep({ onWallet, onDemo }: { onWallet: () => void; onDemo: () => void }) {
  const { publicKey, disconnect } = useWallet()

  return (
    <Panel>
      <StepHeader title="Connect a wallet" step={1} focus={false} />
      <p className="text-lg leading-relaxed text-soft">
        If your clip is rare enough, the bounty goes to this wallet. It is paid in devnet SOL: test money with no cash
        value.
      </p>

      {publicKey ? (
        <div className="flex flex-col gap-3">
          <p className="text-soft">
            Connected as <span className="font-mono text-white">{shortAddress(publicKey.toBase58())}</span>
          </p>
          <Button onClick={onWallet}>Continue</Button>
          <Button variant="secondary" onClick={() => disconnect().catch(() => {})}>
            Use a different wallet
          </Button>
        </div>
      ) : (
        <WalletPicker />
      )}

      <DevnetHelp />

      <div className="flex flex-col gap-3 border-t border-white/10 pt-6">
        <Button variant="secondary" onClick={onDemo}>
          Try without a wallet
        </Button>
        <p className="text-soft">
          Demo mode scores your clip the same way and shows you why, but it pays nothing. A demo clip cannot be claimed
          later.
        </p>
      </div>
    </Panel>
  )
}
