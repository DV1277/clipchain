'use client'
import { ReactNode, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Button } from '@/ui/Button'
import { SoundToggle } from '@/sound/SoundToggle'
import { useEntry } from '@/session/entry'
import { DESTINATIONS, useShell } from './nav'

// The sheet and its drawer code arrive the first time a sheet is asked for.
const EntrySheet = dynamic(() => import('./EntrySheet'), { ssr: false })

export function AppShell({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient())
  const path = usePathname()
  const verdict = useShell((s) => s.verdict)
  const asked = useEntry((s) => s.entry !== null)
  const feeding = path === '/score'
  const tabs = !feeding || verdict

  return (
    <QueryClientProvider client={client}>
      <div className="r-root app" data-tabs={tabs || undefined}>
        <header className="app__bar">
          {/* Not prefetched: the landing page's code is no use to someone mid-score. */}
          <Link href="/" className="app__logo" prefetch={false}>
            <img src="/logo.png" alt="" width={48} height={26} />
            <span>Clipchain</span>
          </Link>
          <nav className="app__links" aria-label="Main">
            {DESTINATIONS.map((d) => (
              <Link key={d.href} href={d.href} aria-current={path === d.href ? 'page' : undefined}>
                {d.link}
              </Link>
            ))}
          </nav>
          <SoundToggle />
          {!feeding && (
            <Button small href="/score">
              Drop a clip
            </Button>
          )}
        </header>
        <main className="app__main">{children}</main>
        {tabs && (
          <nav className="app__tabs" aria-label="Main">
            {DESTINATIONS.map((d) => (
              <Link key={d.href} href={d.href} aria-current={path === d.href ? 'page' : undefined}>
                <d.icon size={22} weight="bold" aria-hidden />
                {d.tab}
              </Link>
            ))}
          </nav>
        )}
        {asked && <EntrySheet />}
      </div>
    </QueryClientProvider>
  )
}
