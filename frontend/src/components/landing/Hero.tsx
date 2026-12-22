'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { motion, useMotionValue, useReducedMotion, useSpring } from 'framer-motion'
import { getStats, Stats } from '@/lib/api'
import { ExternalLink, Logo, buttonStyle } from '@/components/ui'
import { formatSol } from '@/lib/text'
import { MatrixRain, GlowOrbs, GridOverlay, Particles } from './FloatingElements'
import { REPO_URL } from './HowItWorks'

/* ── Waveform heights (stable, no Math.random in render) ── */
const WAVEFORM = [14, 26, 10, 32, 18, 36, 12, 28, 8, 22, 30, 16]

const CORNERS = [
  'top-2 left-2 border-t border-l',
  'top-2 right-2 border-t border-r',
  'bottom-2 left-2 border-b border-l',
  'bottom-2 right-2 border-b border-r',
]

/** An invented receipt that shows what a result looks like. Labelled as such. */
function ExampleReceipt() {
  const still = useReducedMotion()
  return (
    <figure className="relative w-full max-w-[420px]">
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-6 rounded-3xl"
        style={{ background: 'radial-gradient(ellipse at center, rgba(34,211,238,0.07) 0%, transparent 70%)', filter: 'blur(24px)' }}
      />
      <div className="scanlines relative overflow-hidden rounded-xl border border-cyan/25 bg-panel shadow-[0_24px_48px_rgba(0,0,0,0.6)]">
        <figcaption className="flex items-center justify-between border-b border-cyan/15 bg-cyan/5 px-4 py-3">
          <span className="font-display text-xs font-bold tracking-widest text-cyan">EXAMPLE RECEIPT</span>
          <span className="text-sm text-mute">Not a real clip</span>
        </figcaption>

        <div className="px-4 pt-4" aria-hidden>
          <div
            className="relative h-24 overflow-hidden rounded-md border border-cyan/15 bg-black/70 sm:h-32"
            style={{
              backgroundImage:
                'linear-gradient(rgba(34,211,238,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(34,211,238,0.05) 1px, transparent 1px)',
              backgroundSize: '18px 18px',
            }}
          >
            {!still && (
              <motion.div
                className="absolute left-0 right-0 h-px"
                style={{ background: 'linear-gradient(90deg, transparent, rgba(34,211,238,0.8), transparent)' }}
                animate={{ top: ['0%', '100%'] }}
                transition={{ duration: 2.4, repeat: Infinity, ease: 'linear' }}
              />
            )}
            {CORNERS.map((c) => (
              <div key={c} className={`absolute h-3.5 w-3.5 border-cyan/50 ${c}`} />
            ))}
            <div className="absolute inset-0 flex items-center justify-center gap-0.5">
              {WAVEFORM.map((h, i) => (
                <motion.div
                  key={i}
                  className="w-1 rounded-xs bg-cyan opacity-65"
                  style={{ height: h }}
                  animate={still ? undefined : { height: [h, h * 0.4, h] }}
                  transition={{ duration: 0.8 + (i % 4) * 0.2, repeat: Infinity, ease: 'easeInOut', delay: i * 0.06 }}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-4 p-4">
          <div>
            <div className="mb-1.5 flex items-baseline justify-between">
              <span className="text-soft">Waterspout over the sea</span>
              <span className="font-display text-lg font-bold text-[#fb923c]">8.0 / 10</span>
            </div>
            <div className="h-1.5 rounded-full bg-white/10">
              <motion.div
                className="h-full rounded-full bg-[#fb923c]"
                initial={{ width: 0 }}
                animate={{ width: '80%' }}
                transition={{ duration: still ? 0 : 1.4, delay: 0.5, ease: 'easeOut' }}
              />
            </div>
          </div>
          <dl className="flex flex-col gap-1.5 border-y border-cyan/10 py-3">
            {['Google Gemini', 'TwelveLabs'].map((name) => (
              <div key={name} className="flex justify-between">
                <dt className="text-soft">{name}</dt>
                <dd className="font-medium text-white">Rare</dd>
              </div>
            ))}
          </dl>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-soft">8.0 × 8.0 × 0.001</span>
            <span className="font-display text-lg font-bold text-lime">0.064 SOL</span>
          </div>
        </div>
      </div>
    </figure>
  )
}

/** Real totals from the server. Shows nothing when there is nothing to show. */
function LiveStats() {
  const [stats, setStats] = useState<Stats | null>(null)
  useEffect(() => {
    getStats().then(setStats, () => {})
  }, [])

  const items = stats
    ? [
        { label: 'clips scored', amount: stats.clipsScored, value: stats.clipsScored.toLocaleString('en-US') },
        { label: 'devnet SOL paid', amount: stats.solPaid, value: formatSol(stats.solPaid) },
        { label: stats.wallets === 1 ? 'wallet paid' : 'wallets paid', amount: stats.wallets, value: stats.wallets.toLocaleString('en-US') },
      ].filter((i) => i.amount > 0)
    : []
  if (!items.length) return null

  return (
    <dl className="flex flex-wrap gap-x-9 gap-y-4">
      {items.map((i) => (
        <div key={i.label} className="flex flex-col-reverse">
          <dt className="text-sm text-soft">{i.label}</dt>
          <dd className="font-display text-2xl font-bold text-white">{i.value}</dd>
        </div>
      ))}
    </dl>
  )
}

const NAV_LINK = 'flex min-h-11 items-center text-soft transition hover:text-cyan'

export default function Hero() {
  const rawX = useMotionValue(0)
  const rawY = useMotionValue(0)
  const x = useSpring(rawX, { stiffness: 38, damping: 18, mass: 0.8 })
  const y = useSpring(rawY, { stiffness: 38, damping: 18, mass: 0.8 })
  const still = useReducedMotion()

  useEffect(() => {
    if (still) return
    const handleMove = (e: MouseEvent) => {
      rawX.set(e.clientX - window.innerWidth / 2)
      rawY.set(e.clientY - window.innerHeight / 2)
    }
    window.addEventListener('mousemove', handleMove, { passive: true })
    return () => window.removeEventListener('mousemove', handleMove)
  }, [rawX, rawY, still])

  return (
    <>
      <nav
        aria-label="Main"
        className="sticky top-0 z-50 flex items-center justify-between gap-3 border-b border-cyan/10 bg-ink/95 px-4 py-2.5 backdrop-blur-sm sm:px-8"
      >
        <Logo />
        <div className="hidden items-center gap-8 md:flex">
          <a href="#how-it-works" className={NAV_LINK}>
            How it works
          </a>
          <a href="#good-to-know" className={NAV_LINK}>
            Good to know
          </a>
          <ExternalLink href={REPO_URL} className={NAV_LINK}>
            GitHub
          </ExternalLink>
        </div>
        <Link href="/app" className={`${buttonStyle.primary} min-h-11! rounded-lg! px-4! py-2! text-xs!`}>
          Score a clip
        </Link>
      </nav>

      <main className="relative flex items-center overflow-hidden lg:min-h-[calc(100vh-70px)]">
        <div aria-hidden>
          <MatrixRain />
          <GlowOrbs x={x} y={y} />
          <GridOverlay x={x} y={y} />
          <Particles x={x} y={y} />
        </div>
        <div
          className="pointer-events-none absolute bottom-0 left-0 right-0 z-10 h-28"
          style={{ background: 'linear-gradient(to top, #0b0b0f, transparent)' }}
        />

        <div className="relative z-20 mx-auto flex w-full max-w-7xl flex-col items-center gap-12 px-5 py-12 sm:px-8 sm:py-16 lg:flex-row">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1, duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
            className="flex w-full flex-1 flex-col gap-7"
          >
            <h1 className="font-display text-[clamp(1.9rem,5vw,4.4rem)] font-black leading-[1.05]">
              <span className="glitch block text-white" data-text="CAPTURE THE">
                CAPTURE THE
              </span>
              <span
                className="glitch block text-cyan"
                data-text="UNCHAINABLE."
                style={{ textShadow: '0 0 40px rgba(34,211,238,0.35)' }}
              >
                UNCHAINABLE.
              </span>
            </h1>
            <p className="max-w-lg text-lg leading-relaxed text-soft">
              Upload a short clip you filmed. Two AI models judge how rare the moment is and show you why. Rare clips earn
              a bounty in devnet SOL, Solana’s test money.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Link href="/app" className={buttonStyle.primary}>
                Score a clip
              </Link>
              <a href="#how-it-works" className={buttonStyle.secondary}>
                How it works
              </a>
            </div>
            <LiveStats />
          </motion.div>

          <motion.div
            initial={{ opacity: 0, x: 36 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.3, duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
            className="flex w-full flex-1 justify-center lg:justify-end"
          >
            <ExampleReceipt />
          </motion.div>
        </div>
      </main>
    </>
  )
}
