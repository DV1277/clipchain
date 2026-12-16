'use client'
import { useEffect, useRef, useState } from 'react'
import { useWallet } from '@solana/wallet-adapter-react'
import { WalletName, WalletReadyState } from '@solana/wallet-adapter-base'
import { ExternalLink, Notice, Spinner } from './ui'
import { isUserRejection } from '@/lib/text'

const WALLETS = [
  {
    name: 'Phantom',
    install: 'https://phantom.com/download',
    // Opens this page inside the wallet app, where signing works on a phone.
    openInApp: (url: string, origin: string) =>
      `https://phantom.app/ul/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(origin)}`,
  },
  {
    name: 'Solflare',
    install: 'https://solflare.com/download',
    openInApp: (url: string, origin: string) =>
      `https://solflare.com/ul/v1/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(origin)}`,
  },
]

const ROW =
  'flex min-h-14 w-full items-center gap-3 rounded-xl border border-white/20 bg-white/[0.03] px-4 py-3 text-left transition hover:border-cyan disabled:opacity-60'

export default function WalletPicker() {
  const { wallets, wallet, select, connect } = useWallet()
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Wallets and the device are only known in the browser. Null means not looked yet,
  // which keeps the first render the same as the prerendered page.
  const [onPhone, setOnPhone] = useState<boolean | null>(null)

  useEffect(() => setOnPhone(/android|iphone|ipad|ipod/i.test(navigator.userAgent)), [])

  // select() only takes effect on the next render, so connecting waits here.
  // The library clears the selected wallet when a request is refused, which runs
  // this effect again, so a ref (not effect cleanup) tracks the request.
  const requested = useRef(false)
  useEffect(() => {
    if (!pending || wallet?.adapter.name !== pending || requested.current) return
    requested.current = true
    connect()
      .catch((err) =>
        setError(
          isUserRejection(err)
            ? `You cancelled the ${pending} request. Nothing was connected. Press ${pending} to try again.`
            : `${pending} did not connect. Unlock the wallet, then try again.`
        )
      )
      .finally(() => {
        requested.current = false
        setPending(null)
      })
  }, [pending, wallet, connect])

  const start = (name: string) => {
    setError(null)
    setPending(name)
    select(name as WalletName)
  }

  if (onPhone === null) return <div role="status" className="min-h-32 text-soft">Looking for wallets</div>

  const isReady = (name: string) =>
    wallets.some((w) => w.adapter.name === name && w.readyState === WalletReadyState.Installed)
  // Android phones get an extra adapter that talks to installed wallet apps.
  const mobileAdapter = wallets.find((w) => w.adapter.name === 'Mobile Wallet Adapter')

  return (
    <div className="flex flex-col gap-3">
      {mobileAdapter && (
        <button type="button" className={ROW} disabled={!!pending} onClick={() => start(mobileAdapter.adapter.name)}>
          <span className="flex-1 font-semibold">Use a wallet app on this phone</span>
          {pending === mobileAdapter.adapter.name ? <Spinner /> : <span className="text-sm text-cyan">Connect</span>}
        </button>
      )}
      {WALLETS.map(({ name, install, openInApp }) => {
        const icon = wallets.find((w) => w.adapter.name === name)?.adapter.icon
        const label = (
          <>
            {/* A data URI shipped with the adapter package. */}
            {icon && <img src={icon} alt="" width={28} height={28} className="rounded" />}
            <span className="flex-1 font-semibold text-white">{name}</span>
          </>
        )
        if (isReady(name)) {
          return (
            <button key={name} type="button" className={ROW} disabled={!!pending} onClick={() => start(name)}>
              {label}
              {pending === name ? (
                <span className="flex items-center gap-2 text-sm text-cyan">
                  <Spinner /> Approve in {name}
                </span>
              ) : (
                <span className="text-sm font-medium text-cyan">Connect</span>
              )}
            </button>
          )
        }
        return onPhone ? (
          <a key={name} className={ROW} href={openInApp(window.location.href, window.location.origin)}>
            {label}
            <span className="text-sm font-medium text-cyan">Open in {name} app</span>
          </a>
        ) : (
          <ExternalLink key={name} className={ROW} href={install}>
            {label}
            <span className="text-sm font-medium text-cyan">Not found. Install</span>
          </ExternalLink>
        )
      })}
      <div aria-live="polite">{error && <Notice tone="warn">{error}</Notice>}</div>
      {onPhone && (
        <p className="text-soft">
          On a phone, wallets work from inside their own app. The button above opens this page there.{' '}
          <ExternalLink href="https://phantom.com/download">Get Phantom</ExternalLink>
        </p>
      )}
      {!onPhone && !WALLETS.some((w) => isReady(w.name)) && (
        <p className="text-sm text-mute">Already installed one? Reload this page so it can be found.</p>
      )}
    </div>
  )
}

export function DevnetHelp() {
  return (
    <details className="group rounded-xl border border-white/15 bg-white/[0.03]">
      <summary className="min-h-11 cursor-pointer px-4 py-3 font-semibold text-white">
        How to see devnet SOL in your wallet
      </summary>
      <div className="flex flex-col gap-3 px-4 pb-4 leading-relaxed text-soft">
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>Open Phantom and go to Settings.</li>
          <li>Open Developer Settings.</li>
          <li>Turn on Testnet Mode and choose Solana Devnet.</li>
        </ol>
        <p>In Solflare, go to Settings, then Network, and choose Devnet.</p>
        <p>
          You can connect and claim without changing this. It only affects whether your wallet shows the payout. Turn
          it off again to see your normal balance.
        </p>
      </div>
    </details>
  )
}
