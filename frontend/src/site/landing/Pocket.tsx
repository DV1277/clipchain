// Scene 6: phones sliding past on solid purple. The screens are drawings of the
// app's steps with the example clips, so they are hidden from screen readers and
// described underneath.
import { Check } from '@phosphor-icons/react/ssr'
import type { ReactNode } from 'react'
import { BLOCKS } from '@/stage/examples'
import { Glitch } from '@/ui/Glitch'
import { bounty } from '@/site/rules'

/** The goo's outline at rest, from the prototype's wobbling blob. */
function blob() {
  const W = 264
  const H = 330
  const n = 40
  const p = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 6.2832
    const c = Math.cos(a)
    const s = Math.sin(a)
    const k = Math.pow(Math.abs(c) ** 5 + Math.abs(s) ** 5, -0.2)
    const w = 0.94 - 0.05 * Math.sin(a * 5) - 0.035 * Math.sin(a * 9)
    return [W / 2 + c * k * w * (W / 2) * 0.98, H / 2 + s * k * w * (H / 2) * 0.98]
  })
  const at = (v: number) => v.toFixed(1)
  return (
    p
      .map((q, i) => {
        const r = p[(i + 1) % n]
        const mid = `${at((q[0] + r[0]) / 2)} ${at((q[1] + r[1]) / 2)}`
        return i ? `Q${at(q[0])} ${at(q[1])} ${mid}` : `M${mid}`
      })
      .join(' ') + `Q${at(p[0][0])} ${at(p[0][1])} ${at((p[0][0] + p[1][0]) / 2)} ${at((p[0][1] + p[1][1]) / 2)}Z`
  )
}

/** Still rain made of the example files' real hashes. */
function Rain() {
  return (
    <span className="l-rain" aria-hidden>
      {BLOCKS.map((b) => b.sha256.slice(0, 40)).join(' ')}
    </span>
  )
}

const [eclipse, launch, landing, , volcano] = BLOCKS

function Phone({ name, says, screen, className }: { name: string; says: string; screen: ReactNode; className?: string }) {
  return (
    <li className="l-ph">
      <div className={['l-scr', className].filter(Boolean).join(' ')} aria-hidden>
        {screen}
      </div>
      <b className="r-big">{name}</b>
      <span className="r-vh">{says}</span>
    </li>
  )
}

export function Pocket() {
  return (
    <section className="l-pocket" aria-labelledby="pocket-title">
      <div id="pocket-title">
        <Glitch text="In your pocket" />
      </div>
      <p className="l-pocket__lead">It runs in your phone&apos;s browser. No app store.</p>
      <div className="l-rackwrap" tabIndex={0} role="group" aria-label="Five screens, one for each step">
        <ol className="l-rack">
          <Phone
            name="Drop"
            says="Pick a clip or record one, tick that you filmed it, then press Feed it."
            screen={
              <>
                <Rain />
                <h3 className="r-big">Feed the machine</h3>
                <div className="l-drop">
                  <svg viewBox="0 0 264 330" preserveAspectRatio="none">
                    <path fill="#0d0d14" stroke="#14F195" strokeWidth="3" d={blob()} />
                  </svg>
                  <span>
                    Tap to pick
                    <br />
                    or record now
                  </span>
                </div>
                <div className="l-ok">
                  <i>
                    <Check weight="bold" />
                  </i>
                  <span>I filmed this and I&apos;m 18+. AI services watch it. Private. Deleted after 30 days unless you share it or the law requires us to keep it.</span>
                </div>
                <span className="l-btn">Feed it</span>
              </>
            }
          />
          <Phone
            name="Scan"
            says="The machine reads the frames, hunts for copies and weighs the odds."
            className="l-scr--scan"
            screen={
              <>
                <img src={eclipse.image} alt="" loading="lazy" decoding="async" />
                <Rain />
                <div>
                  <h3 className="r-big">Hunting for copies</h3>
                  <p className="r-data">Reading frames ✓</p>
                  <p className="r-data">Weighing the odds next</p>
                </div>
              </>
            }
          />
          <Phone
            name="Score"
            says={`The verdict: for the example rocket landing, ${landing.score.toFixed(1)}, Rare, worth ${landing.amount} test SOL.`}
            className="l-scr--uv"
            screen={
              <>
                <div className="l-score r-big">{landing.score.toFixed(1)}</div>
                <h3 className="r-big">Rare</h3>
                <img src={landing.image} alt="" loading="lazy" decoding="async" />
                <p>A rocket landing on its tail. Few people ever film this.</p>
                <div className="l-sum r-data">
                  <span>Bounty</span>
                  <span>{landing.amount} test SOL</span>
                </div>
                <span className="l-btn l-btn--dark">Claim it</span>
              </>
            }
          />
          <Phone
            name="Sign in"
            says="Sign in with a Solana wallet, or without one using Google or an email code. A wallet is only needed to claim."
            screen={
              <>
                <Rain />
                <h3 className="r-big">Lock it in</h3>
                <p>Sign in and the bounty is yours.</p>
                <div className="l-list">
                  <span className="l-btn">Phantom</span>
                  <span className="l-btn l-btn--uv">Solflare</span>
                  <span className="r-data">No wallet? Fine.</span>
                  <span className="l-btn l-btn--quiet">Google</span>
                  <span className="l-btn l-btn--quiet">Email code</span>
                </div>
              </>
            }
          />
          <Phone
            name="Your chain"
            says="Your chain keeps every clip you have scored, and the bounties you have not claimed yet."
            screen={
              <>
                <h3 className="r-big">Your chain</h3>
                <div className="l-grid">
                  {[eclipse, landing, volcano, launch].map((b) => (
                    <div key={b.sha256}>
                      <img src={b.image} alt="" loading="lazy" decoding="async" />
                      <b className="r-data">{b.score.toFixed(1)}</b>
                    </div>
                  ))}
                </div>
                <div className="l-owed">
                  <span className="r-data">Unclaimed</span>
                  <b className="r-big">{bounty(Math.round(landing.score * 10))} SOL</b>
                  <span className="r-data">Test money, no cash value</span>
                </div>
              </>
            }
          />
        </ol>
      </div>
      <p className="l-pocket__note">Screens drawn with example clips. Their scores are real results.</p>
    </section>
  )
}
