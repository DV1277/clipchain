import { Clip } from '@/lib/api'
import { Notice } from '@/components/ui'
import { percent } from '@/lib/text'

interface Copy {
  title: string
  body: string
  next: string
}

/** Plain text for every way a clip can end without a score. */
function copyFor(clip: Clip): Copy {
  switch (clip.status) {
    case 'needs_review':
      if (clip.receipt?.agreement === 'single') {
        return {
          title: 'No score: one model was missing',
          body: 'Only one of the two AI models gave an answer, and a score needs both.',
          next: 'Nothing is wrong with your clip. Submit the same clip again later and both models will get another try.',
        }
      }
      if (clip.demo) {
        return {
          title: 'No score: not clear enough',
          body: 'The AI models could not settle this clip on their own.',
          next: 'With a wallet, a clip like this is held for a person to check. Demo clips are not, so this one stays without a score. You can see below what each model said.',
        }
      }
      return {
        title: 'Held for a person to check',
        body: clip.message ?? 'The AI models could not settle this clip on their own.',
        next: 'There is no score and no payout unless a person approves it, and we cannot say when that will be. Keep the link to this receipt and check back here. Sending the same clip again will not help: it will be refused as a duplicate.',
      }
    case 'rejected':
      return {
        title: 'Declined after review',
        body: clip.message ?? 'A person checked this clip and declined it.',
        next: 'A person made this decision, not the AI models. Nothing is paid for this clip.',
      }
    case 'duplicate': {
      const near = clip.duplicate?.kind === 'near'
      return {
        title: 'Already submitted',
        body:
          clip.message ??
          (near ? 'This clip closely matches one sent in earlier.' : 'This exact file was sent in earlier.'),
        next: `${
          near && clip.duplicate ? `The frames are ${percent(clip.duplicate.similarity)} alike. ` : ''
        }Each clip can earn a bounty once, so this copy was not scored. If the first one was yours, its receipt still works.`,
      }
    }
    case 'unscorable':
      return {
        title: 'This clip could not be scored',
        body: clip.message ?? 'The models could not give a usable answer for this clip.',
        next: 'This is not a low score. Nothing was paid and nothing counts against you. You can send this clip again or try another one.',
      }
    case 'awaiting_upload':
      return {
        title: 'This upload was not finished',
        body: 'A place was reserved for this clip, but it was never sent for scoring.',
        next: 'Start again and upload the clip.',
      }
    default:
      return {
        title: 'Something broke on our side',
        body: clip.message ?? 'The clip could not be processed because of a fault in Clipchain.',
        next: 'Uploading the same clip again is fine: a failed try does not count as a duplicate.',
      }
  }
}

export const outcomeTitle = (clip: Clip) => copyFor(clip).title

export default function Outcome({ clip }: { clip: Clip }) {
  const { body, next } = copyFor(clip)
  return (
    <Notice tone={clip.status === 'error' ? 'error' : 'warn'}>
      <p className="text-lg font-medium text-white">{body}</p>
      <p className="mt-2 text-soft">{next}</p>
    </Notice>
  )
}
