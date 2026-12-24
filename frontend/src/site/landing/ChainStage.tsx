'use client'
// The live half of the chain: the fixed 3D canvas, the scene that drives it, and
// the HUD naming the block on screen.
import { ReactNode, useState } from 'react'
import { Stage } from '@/stage/Stage'
import type { Block } from '@/stage/examples'
import type { World } from '@/stage/world'
import { useCalm } from '@/ui/calm'
import { Scramble } from '@/ui/Scramble'
import { kind, paidLine } from './paid'

const TITLE = { wide: ['PROOF OF', 'RARE'], narrow: ['PROOF', 'OF', 'RARE'] }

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

export function ChainStage({ blocks, head, children }: { blocks: Block[]; head: ReactNode; children: ReactNode }) {
  const calm = useCalm()
  const [active, setActive] = useState(0)
  const b = blocks[active] ?? blocks[0]

  return (
    <>
      <Stage
        title={TITLE}
        heroId="hero"
        chainId={calm ? undefined : 'chain'}
        endId="end"
        blocks={calm ? [] : blocks}
        onBlock={setActive}
        onReady={ready}
        fallback={<div className="l-flat" aria-hidden />}
      />
      <section id="chain" className="l-chain" aria-labelledby="chain-title">
        <div className="l-chain__pin">
          {head}
          <div className="l-hud" aria-hidden data-paid={b.paid || undefined}>
            <div className="l-hud__n r-big">
              <Scramble text={b.score.toFixed(1)} onChange ms={300} step={180} />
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
        {children}
      </section>
    </>
  )
}
