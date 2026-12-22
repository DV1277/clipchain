'use client'
// The fixed 3D canvas and the scene that drives it: the pinned chain of blocks.
// Everything drawn in 3D is also here as text, and the text becomes the scene
// when there is no WebGL or motion is off.
import { useState } from 'react'
import { Stage } from '@/stage/Stage'
import { BLOCKS, type Block } from '@/stage/examples'
import type { World } from '@/stage/world'
import { useCalm } from '@/ui/calm'
import { Glitch } from '@/ui/Glitch'
import { Scramble } from '@/ui/Scramble'
import { PAYOUT_TX_URL } from '@/site/rules'

const TITLE = { wide: ['PROOF OF', 'RARE'], narrow: ['PROOF', 'OF', 'RARE'] }
const paidLine = (b: Block) => (b.paid ? `Paid ${b.amount} test SOL` : `Worth ${b.amount} test SOL`)
const kind = (b: Block) => (b.paid ? 'paid on devnet' : 'test clip, not paid')

let redraw: (() => void) | null = null

/** The flat headline steps aside once the 3D one is on screen. */
function ready(world: World | null) {
  const hero = document.getElementById('hero')
  if (redraw) removeEventListener('resize', redraw)
  redraw = null
  if (!world) return hero?.removeAttribute('data-3d')
  // A still stage only draws on scroll, so resizing would leave it blank.
  // bench(1) draws one frame. Remove once world.ts redraws on resize.
  redraw = () => {
    if (document.querySelector<HTMLElement>('.r-stage')?.dataset.tier === 'still') world.bench(1)
  }
  addEventListener('resize', redraw)
  requestAnimationFrame(() => requestAnimationFrame(() => hero?.setAttribute('data-3d', '')))
}

export function ChainScene() {
  const calm = useCalm()
  const [active, setActive] = useState(0)
  const b = BLOCKS[active] ?? BLOCKS[0]

  return (
    <>
      <Stage
        title={TITLE}
        heroId="hero"
        chainId={calm ? undefined : 'chain'}
        endId="end"
        blocks={calm ? [] : BLOCKS}
        onBlock={setActive}
        onReady={ready}
        fallback={<div className="l-flat" aria-hidden />}
      />
      <section id="chain" className="l-chain" aria-labelledby="chain-title">
        <div className="l-chain__pin">
          <div className="l-chain__head">
            <div id="chain-title">
              <Glitch text={'One clip.\nOne block.\nOne payout.'} className="l-chain__title" />
            </div>
            <p>
              Real scores on test clips. Green blocks were paid on devnet, purple ones were not.{' '}
              <a href={PAYOUT_TX_URL} target="_blank" rel="noopener noreferrer">
                See a payment on Solana<span className="r-vh"> (opens in a new tab)</span>
              </a>
            </p>
          </div>
          <div className="l-hud" aria-hidden data-paid={b.paid || undefined}>
            <div className="l-hud__n r-big">
              <Scramble text={b.score.toFixed(1)} onChange ms={300} />
            </div>
            <div className="l-hud__m r-data">
              <b className="r-big">
                <Scramble text={b.title} onChange ms={420} />
              </b>
              <span>
                <em>{paidLine(b)}</em> ({kind(b)})
              </span>
              <span className="l-hud__h">
                <Scramble text={`#${b.sha256.slice(0, 32)}`} onChange ms={620} />
              </span>
              <span className="l-hud__c">{b.credit}</span>
            </div>
          </div>
        </div>
        <ul className="l-blocks" aria-label="The blocks">
          {BLOCKS.map((x) => (
            <li key={x.sha256} data-paid={x.paid || undefined}>
              <img src={x.image} alt="" width={512} height={512} loading="lazy" decoding="async" />
              <b className="r-big">{x.score.toFixed(1)}</b>
              <span className="l-blocks__t">{x.title}</span>
              <span className="r-data">
                {paidLine(x)} ({kind(x)})
              </span>
              <span className="r-data l-hud__h">#{x.sha256.slice(0, 16)}</span>
              <span className="l-hud__c">{x.credit}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
