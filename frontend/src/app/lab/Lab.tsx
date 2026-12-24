'use client'
import dynamic from 'next/dynamic'
import { useRef, useState } from 'react'
import { Toaster, toast } from 'sonner'
import { Button, Glitch, HoldButton, Scramble, Sheet, Tape, TextField, TickBox, TierCard, type Tier } from '@/ui'
import { SoundToggle } from '@/sound/SoundToggle'
import { Stage, type StageStats } from '@/stage/Stage'
import { BLOCKS, FEED_CLIPS } from '@/stage/examples'
import type { World } from '@/stage/world'
import { GooBox } from '@/goo/GooBox'
import VerdictLab from './VerdictLab'
import AccountLab from './AccountLab'
import WatchLab from './WatchLab'
import './lab.css'

// Their states are dated from now, so they are only drawn in the browser.
const AdminLab = dynamic(() => import('./AdminLab'), { ssr: false })
const ReportLab = dynamic(() => import('./ReportLab'), { ssr: false })

const TIERS: Tier[] = [
  { name: 'Common', from: '0+', line: 'Waves. Traffic. Your dog.', pay: 'Pays nothing', bg: '#23232D', fg: '#E9FFF4', foil: 0 },
  { name: 'Uncommon', from: '5+', line: 'A whale breach. A clean lightning bolt.', pay: '6.0 pays 0.036', bg: '#3A2A63', fg: '#ffffff', foil: 0.12 },
  { name: 'Rare', from: '7+', line: 'A tornado touching down. A total eclipse.', pay: 'Pays from 0.049', bg: '#9945FF', fg: '#030305', foil: 0.2 },
  { name: 'Extreme', from: '8.5+', line: 'A bridge coming down. A fireball that lights the ground.', pay: 'Pays from 0.072', bg: '#14F195', fg: '#030305', foil: 0.3 },
  { name: 'Once in a lifetime', from: '9.5+', line: 'It happened once. You had your phone out.', pay: 'Pays up to 0.1', bg: '#8e8e9a', fg: '#030305', foil: 0.85 },
]

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" className="lab-switch" aria-pressed={on} onClick={() => onChange(!on)}>
      <i aria-hidden />
      {label}
    </button>
  )
}

export default function Lab() {
  const [stats, setStats] = useState<StageStats | null>(null)
  const [ms, setMs] = useState<number | null>(null)
  const [calm, setCalm] = useState(false)
  const [zoom, setZoom] = useState(false)
  const [block, setBlock] = useState(0)
  const [ticked, setTicked] = useState(false)
  const [tickError, setTickError] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [sheet, setSheet] = useState(false)
  const [busy, setBusy] = useState(false)
  const world = useRef<World | null>(null)
  const b = BLOCKS[block] ?? BLOCKS[0]

  return (
    <div className="r-root lab">
      <Stage
        title={{ wide: ['PROOF OF', 'RARE'], narrow: ['PROOF', 'OF', 'RARE'] }}
        heroId="lab-hero"
        chainId="lab-chain"
        endId="lab-end"
        blocks={BLOCKS}
        onBlock={setBlock}
        onStats={setStats}
        onReady={(w) => (world.current = w)}
        fallback={<div className="lab-flat" />}
      />
      <Toaster position="bottom-center" toastOptions={{ unstyled: true, classNames: { toast: 'lab-toast' } }} />

      <header className="lab-bar">
        <span className="r-big lab-logo">Clipchain lab</span>
        <span className="r-data lab-stats" role="status">
          {stats ? `${stats.tier} · ${stats.fps} fps · sharpness ${stats.res.toFixed(2)}` : 'loading 3D'}
          {ms !== null && ` · ${ms} ms a frame`}
        </span>
        <button type="button" className="lab-switch" onClick={() => setMs(world.current?.bench() ?? null)}>
          Measure
        </button>
        <Switch
          label="Reduce motion"
          on={calm}
          onChange={(v) => {
            setCalm(v)
            document.documentElement.dataset.calm = String(v)
          }}
        />
        <Switch
          label="Zoom 200%"
          on={zoom}
          onChange={(v) => {
            setZoom(v)
            ;(document.documentElement.style as CSSStyleDeclaration & { zoom: string }).zoom = v ? '2' : ''
          }}
        />
        <SoundToggle />
      </header>

      <main className="lab-main">
        <section id="lab-hero" className="lab-hero">
          <h1 className="r-vh">Proof of rare</h1>
          <div className="lab-hero__row">
            <p>
              You filmed something nobody else did. <b>Drop the clip.</b> The machine scores how rare it is. Rare ones pay out in test SOL.
            </p>
            <div className="lab-acts">
              <Button href="#lab-goo">Drop a clip</Button>
              <Button href="#lab-chain" variant="second">
                See the chain
              </Button>
            </div>
          </div>
        </section>

        <Tape words={['Drop it', 'Score it', 'Chain it']} />

        <div id="lab-goo">
          <GooBox
            clips={FEED_CLIPS}
            onFile={(file) => toast(`In the app, ${file.name} would start scoring now.`)}
            heading={
              <>
                <Glitch text="Feed the machine" className="r-goo__heading" />
                <p className="r-goo__how">Drag a clip into the goo. Or just tap one.</p>
              </>
            }
          />
        </div>

        <section id="lab-chain" className="lab-chain">
          <div className="lab-chain__pin">
            <Glitch text={'One clip.\nOne block.\nOne payout.'} className="lab-chain__title" />
            <div className="lab-hud">
              <div className="lab-hud__n r-big">
                <Scramble text={b.score.toFixed(1)} onChange ms={300} step={180} />
              </div>
              <div className="lab-hud__m r-data">
                <b className="r-big">
                  <Scramble text={b.title} onChange ms={420} />
                </b>
                <span>
                  <em>{b.paid ? `Paid ${b.amount} SOL` : `Worth ${b.amount} SOL`}</em> {b.paid ? '(test SOL)' : '(test clip)'}
                </span>
                <span className="lab-hud__h">
                  <Scramble text={`#${b.sha256.slice(0, 32)}`} onChange ms={620} />
                </span>
                {b.tx && (
                  <a href={b.tx} target="_blank" rel="noopener noreferrer">
                    See it on Solana<span className="r-vh"> (opens in a new tab)</span>
                  </a>
                )}
                <span className="lab-hud__credit">{b.credit}</span>
              </div>
            </div>
          </div>
        </section>

        <section className="lab-parts">
          <Glitch text="The parts" />
          <div className="lab-grid">
            <div className="lab-card">
              <h3>Buttons</h3>
              <div className="lab-stack">
                <Button onClick={() => toast('Main button pressed.')}>Drop a clip</Button>
                <Button variant="uv">Solflare</Button>
                <Button variant="second">See the chain</Button>
                <Button variant="quiet">Google</Button>
                <Button variant="danger">Delete clip</Button>
                <Button small>Feed it again</Button>
                <Button busy="Sending">Send it</Button>
                <Button disabledReason="Tick the box first">Feed it</Button>
              </div>
            </div>

            <div className="lab-card">
              <h3>Claim, hold to send</h3>
              <p className="lab-note">Hold with a mouse or finger. Enter or a screen reader sends at once.</p>
              <HoldButton onConfirm={() => toast.success('Sent. 0.064 test SOL is on its way.')}>Hold to claim 0.064</HoldButton>
            </div>

            <div className="lab-card">
              <h3>Tick box</h3>
              <TickBox
                checked={ticked}
                onChange={(v) => {
                  setTicked(v)
                  if (v) setTickError(null)
                }}
                error={tickError}
              >
                <b>I filmed this and I&apos;m 18+.</b> AI services (Google, TwelveLabs) watch it. Private. Deleted after 30 days unless you share it or the law requires us to keep it.
              </TickBox>
              <Button wide onClick={() => (ticked ? toast('Feeding the machine.') : setTickError('Tick this first'))}>
                Feed it
              </Button>
            </div>

            <div className="lab-card">
              <h3>Text field</h3>
              <TextField label="Title" value={title} onChange={setTitle} hint="Filled in from what the machine saw. Change it if you like." />
              <TextField label="Place" value="" onChange={() => {}} error="Leave out your home address." />
            </div>

            <div className="lab-card">
              <h3>Sheet</h3>
              <p className="lab-note">Swipe down on a phone, or press Escape.</p>
              <Button variant="second" onClick={() => setSheet(true)}>
                Open the claim sheet
              </Button>
              <Sheet open={sheet} onOpenChange={setSheet} title="Send 0.064 SOL to your wallet?" description="Test money. It has no cash value.">
                <dl className="lab-rows r-data">
                  <dt>Wallet</dt>
                  <dd>Phantom 7xKX…9fQa</dd>
                  <dt>Network fee</dt>
                  <dd>Paid by Clipchain</dd>
                </dl>
                <div className="lab-stack">
                  <Button
                    wide
                    busy={busy ? 'Sending' : null}
                    onClick={() => {
                      setBusy(true)
                      setTimeout(() => {
                        setBusy(false)
                        setSheet(false)
                        toast.success('Sent.')
                      }, 1500)
                    }}
                  >
                    Send it
                  </Button>
                  <Button wide variant="quiet" onClick={() => setSheet(false)}>
                    Not now
                  </Button>
                </div>
              </Sheet>
            </div>

            <div className="lab-card">
              <h3>Loading</h3>
              <div className="r-skeleton" style={{ height: 120 }} />
              <div className="r-skeleton" style={{ height: 18, width: '60%' }} />
            </div>
          </div>
        </section>

        <VerdictLab />

        <AccountLab />

        <ReportLab />

        <AdminLab />

        <WatchLab />

        <section className="lab-tiers">
          <Glitch text="How rare are you?" />
          <div className="lab-fan" tabIndex={0} role="group" aria-label="The five levels">
            {TIERS.map((t, i) => (
              <div key={t.name} style={{ transform: `rotate(${(i - 2) * 3.2}deg) translateY(${[4, 1, 0, 1, 4][i] * 15}px)` }}>
                <TierCard tier={t} />
              </div>
            ))}
          </div>
          <p className="lab-note lab-center r-data">Payouts in test SOL. It has no cash value.</p>
        </section>

        <section id="lab-end" className="lab-end">
          <h2 className="r-big">
            Nobody
            <br />
            will
            <br />
            believe you
          </h2>
          <Button href="#lab-goo">Prove it</Button>
        </section>
      </main>
      <footer className="lab-foot r-data">
        <span>Runs on Solana devnet. Test SOL, no cash value.</span>
        <span>Example clips are public domain or CC0. Credits in /examples/CREDITS.md.</span>
      </footer>
    </div>
  )
}
