'use client'

import { useMemo } from 'react'
import { MotionConfig } from 'framer-motion'
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react'
import { PhantomWalletAdapter } from '@solana/wallet-adapter-phantom'
import { SolflareWalletAdapter } from '@solana/wallet-adapter-solflare'
import { WalletAdapterNetwork } from '@solana/wallet-adapter-base'

const RPC_URL = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || 'https://api.devnet.solana.com'

// Without a handler the library opens the wallet's website in a new tab on
// some errors. WalletPicker shows its own message instead.
const ignoreError = () => {}

export default function WalletContextProvider({ children }: { children: React.ReactNode }) {
  const wallets = useMemo(
    () => [
      new PhantomWalletAdapter(),
      new SolflareWalletAdapter({ network: WalletAdapterNetwork.Devnet }),
    ],
    []
  )

  return (
    <ConnectionProvider endpoint={RPC_URL}>
      <WalletProvider wallets={wallets} autoConnect={false} onError={ignoreError}>
        <MotionConfig reducedMotion="user">{children}</MotionConfig>
      </WalletProvider>
    </ConnectionProvider>
  )
}
