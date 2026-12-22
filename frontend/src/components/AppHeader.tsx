'use client'
import { ReactNode, useEffect, useState } from 'react'
import { useConnection, useWallet } from '@solana/wallet-adapter-react'
import { Logo } from './ui'
import { formatSol, shortAddress } from '@/lib/text'

/** `balanceKey` changes when a payout lands, so the balance is read again. */
export default function AppHeader({
  demo = false,
  balanceKey = '',
  children,
}: {
  demo?: boolean
  balanceKey?: string
  children?: ReactNode
}) {
  const { publicKey } = useWallet()
  const { connection } = useConnection()
  const [sol, setSol] = useState<number | null>(null)

  useEffect(() => {
    let live = true
    setSol(null)
    if (publicKey) {
      connection.getBalance(publicKey).then(
        (lamports) => live && setSol(lamports / 1e9),
        () => {} // The balance is a convenience. Show the address alone.
      )
    }
    return () => {
      live = false
    }
  }, [publicKey, connection, balanceKey])

  return (
    <header className="sticky top-0 z-50 border-b border-cyan/10 bg-ink/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <Logo />
        {demo ? (
          <span className="whitespace-nowrap rounded-sm border border-warn/40 bg-warn/10 px-2.5 py-1.5 text-sm font-medium text-warn">
            Demo, no payout
          </span>
        ) : (
          publicKey && (
            <div className="flex flex-col items-end rounded-sm border border-lime/30 bg-lime/10 px-2.5 py-1 text-sm leading-tight">
              <span className="font-mono text-soft">{shortAddress(publicKey.toBase58())}</span>
              {sol !== null && <span className="font-medium text-lime">{formatSol(sol)} devnet SOL</span>}
            </div>
          )
        )}
      </div>
      {children}
    </header>
  )
}
