import type { Metadata } from 'next'
import './globals.css'
import WalletContextProvider from '@/providers/WalletContextProvider'
import { Space_Grotesk, Orbitron, Stalinist_One, Chakra_Petch, Kode_Mono } from 'next/font/google'

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-space-grotesk',
  display: 'swap',
})

// The Proof of Rare faces. Not preloaded until a page uses them.
const stalinistOne = Stalinist_One({ subsets: ['latin'], weight: '400', variable: '--font-stalinist-one', display: 'swap', preload: false })
const chakraPetch = Chakra_Petch({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-chakra-petch',
  display: 'swap',
  preload: false,
})
const kodeMono = Kode_Mono({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-kode-mono', display: 'swap', preload: false })

const orbitron = Orbitron({
  subsets: ['latin'],
  variable: '--font-orbitron',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Clipchain: AI-scored video bounties on Solana devnet',
  description:
    'Upload a short clip you filmed. Two AI models score how rare the moment is, show you why, and the score pays a bounty in devnet SOL.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${spaceGrotesk.variable} ${orbitron.variable} ${stalinistOne.variable} ${chakraPetch.variable} ${kodeMono.variable}`}>
      <body>
        <WalletContextProvider>{children}</WalletContextProvider>
      </body>
    </html>
  )
}
