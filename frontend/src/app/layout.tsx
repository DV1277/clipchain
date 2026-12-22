import type { Metadata, Viewport } from 'next'
import './globals.css'
import { Space_Grotesk, Orbitron, Stalinist_One, Chakra_Petch, Kode_Mono } from 'next/font/google'
import { Pwa } from '@/pwa/Pwa'

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-space-grotesk',
  display: 'swap',
})

// The Proof of Rare faces. Preloaded, so big type does not reflow the page as it arrives.
const stalinistOne = Stalinist_One({ subsets: ['latin'], weight: '400', variable: '--font-stalinist-one', display: 'swap' })
const chakraPetch = Chakra_Petch({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-chakra-petch',
  display: 'swap',
})
const kodeMono = Kode_Mono({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-kode-mono', display: 'swap' })

const orbitron = Orbitron({
  subsets: ['latin'],
  variable: '--font-orbitron',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Clipchain: AI-scored video bounties on Solana devnet',
  description:
    'Upload a short clip you filmed. Two AI models score how rare the moment is, show you why, and the score pays a bounty in devnet SOL.',
  applicationName: 'Clipchain',
  appleWebApp: { capable: true, title: 'Clipchain', statusBarStyle: 'black' },
  icons: { icon: '/icons/icon-192.png', apple: '/icons/apple-180.png' },
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#030305' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${spaceGrotesk.variable} ${orbitron.variable} ${stalinistOne.variable} ${chakraPetch.variable} ${kodeMono.variable}`}>
      <body>
        {children}
        <Pwa />
      </body>
    </html>
  )
}
