'use client'
import { CSSProperties, PointerEvent } from 'react'
import { isCalm } from './calm'

export interface Tier {
  name: string
  from: string
  line: string
  pay: string
  bg: string
  fg: string
  foil: number
}

/** A rarity level as a foil card that tilts towards the pointer. */
export function TierCard({ tier }: { tier: Tier }) {
  const move = (e: PointerEvent<HTMLElement>) => {
    if (isCalm() || e.pointerType !== 'mouse') return
    const el = e.currentTarget
    const r = el.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width
    const y = (e.clientY - r.top) / r.height
    el.style.setProperty('--mx', `${x * 100}%`)
    el.style.setProperty('--my', `${y * 100}%`)
    el.style.setProperty('--ry', `${(x - 0.5) * 26}deg`)
    el.style.setProperty('--rx', `${(0.5 - y) * 20}deg`)
  }
  const leave = (e: PointerEvent<HTMLElement>) => {
    e.currentTarget.style.setProperty('--rx', '0deg')
    e.currentTarget.style.setProperty('--ry', '0deg')
  }
  const style = { '--card-bg': tier.bg, '--card-fg': tier.fg, '--foil': tier.foil } as CSSProperties
  return (
    <article className="r-card" style={style} onPointerMove={move} onPointerLeave={leave}>
      <div className="r-card__in">
        <h3 className="r-card__name">{tier.name}</h3>
        <span className="r-card__from">{tier.from}</span>
        <p className="r-card__line">{tier.line}</p>
        <span className="r-card__pay">{tier.pay}</span>
      </div>
    </article>
  )
}
