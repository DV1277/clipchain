import type { Metadata } from 'next'
import { SoundToggle } from '@/sound/SoundToggle'
import { Tape } from '@/ui/Tape'
import { SiteFooter } from '@/site/Footer'
import { SiteHeader } from '@/site/Header'
import { ChainScene } from '@/site/landing/ChainScene'
import { End } from '@/site/landing/End'
import { GooScene } from '@/site/landing/GooScene'
import { Hero } from '@/site/landing/Hero'
import { MotionToggle } from '@/site/landing/MotionToggle'
import { Pocket } from '@/site/landing/Pocket'
import { Tiers } from '@/site/landing/Tiers'
import '@/ui/rare.css'
import '@/site/site.css'

export const metadata: Metadata = {
  title: 'Clipchain: Proof of Rare',
  description: 'You filmed something nobody else did. Drop the clip and the machine scores how rare it is. Rare ones pay out in test SOL on Solana devnet.',
}

export default function LandingPage() {
  return (
    <div className="r-root l-root">
      <SiteHeader
        home
        tools={
          <>
            <MotionToggle />
            <SoundToggle />
          </>
        }
      />
      <main id="content">
        <Hero />
        <Tape words={['Drop it', 'Score it', 'Chain it']} />
        <p className="r-vh">Three steps: drop a clip, get it scored, and it is chained.</p>
        <GooScene />
        <ChainScene />
        <Tiers />
        <Pocket />
        <End />
      </main>
      <SiteFooter
        note={
          <p>
            Scores shown are real results on public-domain and CC0 test clips. <a href="/examples/CREDITS.md">Image credits</a>.
          </p>
        }
      />
    </div>
  )
}
