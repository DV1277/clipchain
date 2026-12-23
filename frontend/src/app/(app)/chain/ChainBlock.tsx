'use client'
// One clip on your chain: a still frame, its score, where it stands, and a menu.
import dynamic from 'next/dynamic'
import Link from 'next/link'
import type { ChainClip } from '@shared/account.ts'
import type { ShareStatus } from '@shared/watch.ts'
import { levelOf } from '@/block/copy'
import { HashFace, StillFace } from '@/block/Face'
import { formatDate, formatSol } from '@/lib/text'
import { API_BASE } from '@/score/api'
import { shareWords } from '@/share/words'

const BlockMenu = dynamic(() => import('./BlockMenu'), { ssr: false })

export const blockTitle = (clip: ChainClip) => clip.title ?? clip.receipt?.models[0]?.eventType ?? 'Untitled block'

/** The server says the clip could be paid, and nothing has paid it or is paying it. */
export const toClaim = (clip: ChainClip) => Boolean(clip.payout?.eligible) && (!clip.claim || clip.claim.status === 'failed')

/** The still frame's own address, which only its owner's cookie opens. It does not expire. */
export const stillOf = (clip: ChainClip) =>
  clip.status === 'awaiting_upload' || clip.status === 'processing' ? null : `${API_BASE}/clips/${encodeURIComponent(clip.id)}/still`

export function statusOf(clip: ChainClip): { words: string; tone?: 'owed' | 'paid' } {
  if (clip.claim?.status === 'confirmed') return { words: `Claimed ${formatSol(clip.claim.sol)} SOL`, tone: 'paid' }
  if (clip.claim?.status === 'pending') return { words: 'Sending your bounty' }
  if (toClaim(clip)) return { words: `${formatSol(clip.payout!.sol)} SOL to claim`, tone: 'owed' }
  switch (clip.status) {
    case 'scored':
      return { words: clip.demo ? 'Demo, pays nothing' : 'No bounty' }
    case 'processing':
    case 'awaiting_upload':
      return { words: 'The machine is on it' }
    case 'needs_review':
      return { words: 'A person is checking it' }
    case 'rejected':
      return { words: 'Not this one' }
    case 'duplicate':
      return { words: 'Seen it before' }
    case 'unscorable':
      return { words: 'Couldn’t read it' }
    default:
      return { words: 'We broke. Not scored' }
  }
}

/** What the share sheet needs to know about a block. */
export const shareSubject = (clip: ChainClip) => ({ id: clip.id, title: blockTitle(clip), canWatch: clip.status === 'scored' && !clip.demo })

interface Props {
  clip: ChainClip
  still: string | null
  share?: ShareStatus
  onShare: () => void
  onRename: () => void
  onDelete: () => void
}

export function ChainBlock({ clip, still, share, onShare, onRename, onDelete }: Props) {
  const title = blockTitle(clip)
  const shared = share && shareWords(share)
  const status = statusOf(clip)
  const level = clip.score === null ? null : levelOf(clip.score)
  return (
    <li className="cb" data-tone={level?.tone}>
      <Link href={`/clip/${clip.id}`} className="cb__link">
        <span className="cb__face" aria-hidden>
          {still ? <StillFace src={still} sha256={clip.sha256} /> : <HashFace sha256={clip.sha256} />}
          {level && <b className="cb__score">{clip.score!.toFixed(1)}</b>}
        </span>
        <span className="cb__title">{title}</span>
        {level && (
          <span className="r-vh">
            Score {clip.score!.toFixed(1)} out of 10, {level.label}.
          </span>
        )}
        <span className="cb__status r-data" data-tone={status.tone}>
          {status.words}
        </span>
        {shared && (
          <span className="cb__share r-data" data-tone={shared.tone}>
            <span className="r-vh">Watch: </span>
            {shared.short}
          </span>
        )}
        {share?.state === 'refused' && share.reason && <span className="cb__why">{share.reason}</span>}
        <span className="r-vh">, {formatDate(clip.createdAt)}</span>
      </Link>
      <BlockMenu title={title} onShare={onShare} onRename={onRename} onDelete={onDelete} />
    </li>
  )
}
