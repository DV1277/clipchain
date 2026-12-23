import Link from 'next/link'
import type { ReactNode } from 'react'
import { REPO_URL } from './rules'

export function SiteFooter({ note }: { note?: ReactNode }) {
  return (
    <footer className="s-foot">
      <nav aria-label="More">
        <Link href="/scoring">How scoring works</Link>
        <Link href="/accuracy">How often it is right</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <Link href="/report">Report a clip</Link>
        <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
          Source code<span className="r-vh"> (opens in a new tab)</span>
        </a>
      </nav>
      {note}
      <p className="s-foot__last">Runs on Solana devnet. Test SOL has no cash value.</p>
    </footer>
  )
}
