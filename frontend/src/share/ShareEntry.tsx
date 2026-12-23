'use client'
// The owner's way in from a verdict or block page, and where the share stands.
import { ShareNetwork } from '@phosphor-icons/react'
import { useClipShare } from './api'
import { ShareHost } from './ShareHost'
import { StateNote } from './StateNote'
import { openShare, type ShareSubject } from './store'
import './share.css'

export function ShareEntry({ clip }: { clip: ShareSubject }) {
  const share = useClipShare(clip.id, true).data?.share
  return (
    <div className="sh-entry">
      {share && <StateNote share={share} />}
      <button type="button" className="plainbtn" onClick={() => openShare(clip)}>
        <ShareNetwork size={18} weight="bold" aria-hidden />
        {share && (share.state === 'live' || share.state === 'asked') ? 'Share or take down' : 'Share'}
      </button>
      <ShareHost />
    </div>
  )
}
