// Where a share stands. On its own so a block page does not carry the whole form.
import { Check, Clock, WarningCircle } from '@phosphor-icons/react'
import type { ShareStatus } from '@shared/watch.ts'
import { shareWords } from './words'

export function StateNote({ share }: { share: ShareStatus }) {
  const words = shareWords(share)
  const Icon = words.tone === 'live' ? Check : words.tone === 'wait' ? Clock : WarningCircle
  return (
    <div className="sh-state" data-tone={words.tone}>
      <Icon size={20} weight="bold" aria-hidden />
      <div>
        <p>{words.long}</p>
        {share.state === 'refused' && share.reason && <p className="sh-state__why">Reason: {share.reason}</p>}
      </div>
    </div>
  )
}
