'use client'
import { Button } from '@/ui/Button'
import { Sheet } from '@/ui/Sheet'
import { closeEntry, useEntry, type Entry } from '@/session/entry'
import { formatSol } from '@/lib/text'
import { verdictOf } from './copy'
import { DEFAULT_CONFIG } from './defaults'
import { CopyLink } from './CopyLink'

const COPY: Record<Entry['kind'], { title: string; description: string }> = {
  claim: {
    title: 'Claiming opens with sign-in',
    description: 'Sign-in isn’t built yet, so nothing can be sent today. Your bounty waits with this block.',
  },
  chain: {
    title: 'Your chain opens with sign-in',
    description: 'It isn’t built yet. This block stays at its link.',
  },
  notify: {
    title: 'No alerts yet',
    description: 'Notifications aren’t built yet. The verdict will show up at this link.',
  },
}

export default function EntrySheet() {
  const { entry, open } = useEntry()
  if (!entry) return null
  const bounty = entry.kind === 'claim' ? (verdictOf(entry.clip, DEFAULT_CONFIG)?.bounty ?? 0) : 0
  return (
    <Sheet open={open} onOpenChange={(next) => !next && closeEntry()} {...COPY[entry.kind]}>
      {bounty > 0 && (
        <dl className="sheetrows r-data">
          <dt>Bounty</dt>
          <dd>{formatSol(bounty)} test SOL</dd>
          <dt>Cash value</dt>
          <dd>None, it’s test money</dd>
        </dl>
      )}
      {entry.kind === 'claim' && <p className="sheetnote">Come back on this browser, so the block stays yours.</p>}
      <div className="sheetacts">
        <Button wide onClick={closeEntry}>
          Got it
        </Button>
        <CopyLink clipId={entry.clip.id} />
      </div>
    </Sheet>
  )
}
