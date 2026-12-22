'use client'
import { isPhone, phantomBrowse, PHANTOM_DOWNLOAD, solflareBrowse } from './device'
import type { FoundWallet } from './wallet/useWallets'

interface Props {
  wallets: FoundWallet[] | null
  /** The wallet now being asked. */
  busy?: string | null
  /** True while anything at all is in progress. */
  locked?: boolean
  onPick: (wallet: FoundWallet) => void
  lastName?: string
}

export function WalletButton({ wallet, tone, busy, locked, note, onPick }: { wallet: FoundWallet; tone: 'main' | 'uv'; busy: boolean; locked: boolean; note: string; onPick: () => void }) {
  return (
    <button
      type="button"
      className={`r-btn r-btn--${tone} r-btn--wide wbtn`}
      aria-disabled={locked || undefined}
      aria-busy={busy || undefined}
      onClick={() => !locked && onPick()}
    >
      <span className="r-btn__face">
        <img src={wallet.icon} alt="" width={28} height={28} />
        <span className="wbtn__name">{busy ? 'Check your wallet' : wallet.name}</span>
        <span className="wbtn__tag">{note}</span>
      </span>
    </button>
  )
}

/** One button per wallet found, green then purple. */
export function WalletList({ wallets, busy = null, locked = false, onPick, lastName }: Props) {
  if (!wallets) return <div className="r-skeleton wbtn__skeleton" role="status" aria-label="Looking for wallets" />
  return (
    <>
      {wallets.map((wallet, i) => (
        <WalletButton
          key={wallet.name}
          wallet={wallet}
          tone={i === 0 ? 'main' : 'uv'}
          busy={busy === wallet.name}
          locked={locked}
          note={wallet.name === lastName ? 'Used last time' : 'detected'}
          onPick={() => onPick(wallet)}
        />
      ))}
    </>
  )
}

/** What to do when the wallet you use is not on the list. */
export function OtherWallet({ label = 'Another wallet' }: { label?: string }) {
  return (
    <details className="more">
      <summary>{label}</summary>
      <p>Wallets show up here when they’re installed in this browser.</p>
      {isPhone() ? (
        <p className="more__links">
          <a href={phantomBrowse(window.location.href)}>Open Clipchain in Phantom</a>
          <a href={solflareBrowse(window.location.href)}>Open Clipchain in Solflare</a>
        </p>
      ) : (
        <p className="more__links">
          <a href={PHANTOM_DOWNLOAD} target="_blank" rel="noopener noreferrer">
            Get Phantom<span className="r-vh"> (opens in a new tab)</span>
          </a>
        </p>
      )}
    </details>
  )
}
