import Link from 'next/link'
import type { ReactNode } from 'react'

const LINKS = [
  { id: 'feed', label: 'Feed it' },
  { id: 'chain', label: 'The chain' },
  { id: 'tiers', label: 'Tiers' },
]

/** The top bar. `tools` holds the landing's motion and sound switches. */
export function SiteHeader({ home = false, tools }: { home?: boolean; tools?: ReactNode }) {
  return (
    <>
      <a className="s-skip" href="#content">
        Skip to content
      </a>
      <header className="s-bar" data-home={home || undefined}>
        <Link href="/" className="s-logo">
          <img src="/logo-mark.png" alt="" width={38} height={28} />
          <span>Clipchain</span>
        </Link>
        <nav className="s-nav" aria-label="Sections">
          {LINKS.map((l) =>
            home ? (
              <a key={l.id} href={`#${l.id}`}>
                {l.label}
              </a>
            ) : (
              <Link key={l.id} href={`/#${l.id}`}>
                {l.label}
              </Link>
            ),
          )}
        </nav>
        {tools && <div className="s-tools">{tools}</div>}
        <Link href="/score" className="r-btn r-btn--main r-btn--small s-drop">
          <span className="r-btn__face">Drop a clip</span>
        </Link>
      </header>
    </>
  )
}
