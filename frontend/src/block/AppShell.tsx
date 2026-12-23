'use client'
import { ReactNode, useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Button } from '@/ui/Button'
import { SoundToggle } from '@/sound/SoundToggle'
import { openClaim, openSignIn, useEntry, useSheets } from '@/session/entry'
import { useAuthMethods, useMe } from '@/session/me'
import { markPasskeyOffered, passkeyOffered, pendingSocial, setPendingSocial } from '@/session/memory'
import { canKeepPasskey } from '@/session/device'
import { DESTINATIONS, useShell } from './nav'
import { useWatchConfig } from '@/watch/config'

// Each sheet and its drawer code arrive the first time it is asked for, and the
// wallet code with the sign-in and claim sheets, never before.
const EntrySheet = dynamic(() => import('./EntrySheet'), { ssr: false })
const SignInSheet = dynamic(() => import('@/session/SignInSheet'), { ssr: false })
const ClaimSheet = dynamic(() => import('@/session/ClaimSheet'), { ssr: false })

const TRIP_MS = 10 * 60_000

/** Back from Google or Apple: carry on with what the person was doing. */
function useReturnFromSocial(me: ReturnType<typeof useMe>['data']) {
  const methods = useAuthMethods()
  useEffect(() => {
    if (!me || me.user.isTemporary || !methods) return
    const pending = pendingSocial()
    if (!pending) return
    setPendingSocial(null)
    if (Date.now() - pending.at > TRIP_MS) return
    if (pending.claimClipId) return openClaim({ id: pending.claimClipId })
    if (!methods.passkey || passkeyOffered() || me.methods.some((m) => m.kind === 'passkey')) return
    void canKeepPasskey().then((can) => {
      if (!can) return
      markPasskeyOffered()
      openSignIn('signin', { passkey: true })
    })
  }, [me, methods])
}

function Shell({ children }: { children: ReactNode }) {
  const path = usePathname()
  const verdict = useShell((s) => s.verdict)
  const asked = useEntry((s) => s.entry !== null)
  const signingIn = useSheets((s) => s.signIn !== null)
  const claiming = useSheets((s) => s.claim !== null)
  const me = useMe()
  useReturnFromSocial(me.data)
  const watch = useWatchConfig()
  // Offline, the server cannot say: the tab stays for someone already on Watch.
  const places = DESTINATIONS.filter((d) => !d.watch || watch.watchOpen || (!watch.known && path === d.href))

  const signedIn = Boolean(me.data && !me.data.user.isTemporary)
  const feeding = path === '/score'
  // Claiming from a link has one path, like picking and watching.
  const linked = path.startsWith('/claim/')
  const tabs = !linked && (!feeding || verdict)
  const current = (href: string) => (path === href ? 'page' : undefined)

  return (
    <div className="r-root app" data-tabs={tabs || undefined}>
      <header className="app__bar">
        {/* Not prefetched: the landing page's code is no use to someone mid-score. */}
        <Link href="/" className="app__logo" prefetch={false}>
          <img src="/logo.png" alt="" width={48} height={26} />
          <span>Clipchain</span>
        </Link>
        {!linked && (
          <nav className="app__links flex gap-6" aria-label="Main">
            {places.filter((d) => !d.account || signedIn).map((d) => (
              <Link key={d.href} href={d.href} aria-current={current(d.href)}>
                {d.link}
              </Link>
            ))}
          </nav>
        )}
        <SoundToggle />
        {!linked && !signedIn && me.data !== undefined && (
          <Button small variant="second" onClick={() => openSignIn('signin')}>
            Sign in
          </Button>
        )}
        {!linked && !feeding && (
          <Button small href="/score">
            Drop a clip
          </Button>
        )}
      </header>
      <main className="app__main">{children}</main>
      {tabs && (
        <nav className="app__tabs" aria-label="Main">
          {places.map((d) => (
            <Link key={d.href} href={d.href} aria-current={current(d.href)}>
              <d.icon size={22} weight="bold" aria-hidden />
              {d.tab}
            </Link>
          ))}
        </nav>
      )}
      {asked && <EntrySheet />}
      {signingIn && <SignInSheet />}
      {claiming && <ClaimSheet />}
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient())
  return (
    <QueryClientProvider client={client}>
      <Shell>{children}</Shell>
    </QueryClientProvider>
  )
}
