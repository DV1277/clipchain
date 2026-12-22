'use client'
import { useEffect, useState } from 'react'
import type { FoundWallet } from './standard'

export type { FoundWallet }

/** Loads the wallet code and lists what it finds. Null while it loads. */
export function useWallets(): FoundWallet[] | null {
  const [wallets, setWallets] = useState<FoundWallet[] | null>(null)
  useEffect(() => {
    let stop: (() => void) | undefined
    let gone = false
    void import('./standard')
      .then((standard) => standard.watchWallets(setWallets))
      .then((s) => (gone ? s() : (stop = s)))
      .catch(() => setWallets([]))
    return () => {
      gone = true
      stop?.()
    }
  }, [])
  return wallets
}
