import type { Metadata } from 'next'
import './globals.css'
import WalletContextProvider from '@/providers/WalletContextProvider'
import { Space_Grotesk, Orbitron } from 'next/font/google'

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-space-grotesk',
  display: 'swap',
})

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
    <html lang="en" className={`${spaceGrotesk.variable} ${orbitron.variable}`}>
      <body>
        <WalletContextProvider>{children}</WalletContextProvider>
      </body>
    </html>
  )
}
