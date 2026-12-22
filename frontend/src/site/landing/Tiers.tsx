import Link from 'next/link'
import { Glitch } from '@/ui/Glitch'
import { TierCard, type Tier } from '@/ui/TierCard'
import { bounty, LEVELS, RULES, score, short } from '@/site/rules'

const min = RULES.minScoreX10
const [common, uncommon, rare, extreme, once] = LEVELS

const TIERS: Tier[] = [
  { name: common.label, from: `${common.from}+`, line: 'Waves. Traffic. Your dog.', pay: 'Pays nothing', bg: '#23232D', fg: '#E9FFF4', foil: 0 },
  { name: uncommon.label, from: `${uncommon.from}+`, line: 'A whale breach. A clean lightning bolt.', pay: `${score(min)} pays ${short(bounty(min))}`, bg: '#3A2A63', fg: '#ffffff', foil: 0.12 },
  { name: rare.label, from: `${rare.from}+`, line: 'A tornado touching down. A total eclipse.', pay: `Pays from ${short(bounty(rare.low))}`, bg: '#9945FF', fg: '#030305', foil: 0.2 },
  { name: extreme.label, from: `${extreme.from}+`, line: 'A bridge coming down. A fireball that lights the ground.', pay: `Pays from ${short(bounty(extreme.low))}`, bg: '#14F195', fg: '#030305', foil: 0.3 },
  { name: once.label, from: `${once.from}+`, line: 'It happened once. You had your phone out.', pay: `Pays up to ${short(bounty(100))}`, bg: '#8e8e9a', fg: '#030305', foil: 0.85 },
]

export function Tiers() {
  return (
    <section id="tiers" className="l-tiers" aria-labelledby="tiers-title">
      <div id="tiers-title">
        <Glitch text="How rare are you?" />
      </div>
      <div className="l-fan" tabIndex={0} role="group" aria-label="The five levels">
        {TIERS.map((t) => (
          <div key={t.name} className="l-fan__slot">
            <TierCard tier={t} />
          </div>
        ))}
      </div>
      <p className="l-tiers__note r-data">
        Bounties start at {score(min)}. Amounts are in test SOL, which has no cash value.
      </p>
      <p className="l-tiers__more">
        <Link href="/scoring">How the machine decides</Link>
        <Link href="/accuracy">How often it is right</Link>
      </p>
    </section>
  )
}
