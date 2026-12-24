// The pinned chain of blocks. Everything drawn in 3D is also here as text, and the
// text becomes the scene when there is no WebGL or motion is off. The words are
// rendered on the server; only the parts that move are sent as script.
import { BLOCKS } from '@/stage/examples'
import { Glitch } from '@/ui/Glitch'
import { PAYOUT_TX_URL } from '@/site/rules'
import { ChainStage } from './ChainStage'
import { kind, paidLine } from './paid'

export function ChainScene() {
  return (
    <ChainStage
      blocks={BLOCKS}
      head={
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
      }
    >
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
    </ChainStage>
  )
}
