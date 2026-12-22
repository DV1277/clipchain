'use client'
// One clip from the server, whatever state it is in. /score shows it with the
// file on this device; /clip/[id] shows it with what the server lets the viewer see.
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ApiConfig } from '@shared/api.ts'
import type { FlowClip } from '@shared/flow.ts'
import { Button } from '@/ui/Button'
import { setPendingFile } from '@/score/pending'
import { errorWords } from '@/score/errors'
import { carrySource } from '@/score/sourceKey'
import { isGone, useClip, useConfig } from '@/score/queries'
import { forgetClip, hydrateQueue, keptClip, peekKept, useQueue, type KeptClip } from '@/score/store'
import { resume, useRun } from '@/score/uploader'
import { Chewing } from './Chewing'
import { HashFace, StillFace, VideoFace } from './Face'
import { Verdict } from './Verdict'

interface Props {
  id: string
  initial?: FlowClip | null
  initialConfig?: ApiConfig | null
  /** The server already answered that there is no such clip. */
  missing?: boolean
  /** Show the video this device kept, as /score does. */
  local?: boolean
}

function Plain({ title, children, action, onAction }: { title: string; children: string; action: string; onAction: () => void }) {
  return (
    <div className="plain">
      <h1 className="r-big">{title}</h1>
      <p>{children}</p>
      <Button onClick={onAction}>{action}</Button>
    </div>
  )
}

export function ClipView({ id, initial, initialConfig, missing = false, local = false }: Props) {
  const router = useRouter()
  const query = useClip(id, initial)
  const config = useConfig(initialConfig)
  const job = useQueue((s) => s.job)
  const run = useRun()
  const clip = query.data
  const [kept, setKept] = useState<KeptClip | null>(() => (local ? peekKept(id) : null))
  const watched = useRef(false)

  useEffect(() => {
    void hydrateQueue()
  }, [])
  useEffect(() => {
    if (local) void keptClip(id).then(setKept)
  }, [id, local])

  const status = clip?.status
  if (status === 'processing') watched.current = true
  useEffect(() => {
    if (status && status !== 'processing' && status !== 'awaiting_upload' && useQueue.getState().watching === id) useQueue.setState({ watching: null })
  }, [status, id])

  // Lets go of this clip only. Someone else's block must not cost this device
  // its own unfinished upload.
  const letGo = () => {
    if (useQueue.getState().watching === id) useQueue.setState({ watching: null })
  }
  const another = () => {
    letGo()
    if (peekKept(id)) void forgetClip()
    router.push('/score')
  }

  if (!clip) {
    if (missing || isGone(query.error)) {
      return (
        <Plain title="No block here" action="Feed the machine" onAction={another}>
          Check that the whole link was copied.
        </Plain>
      )
    }
    if (query.error) {
      return (
        <Plain title="No answer" action="Try again" onAction={() => void query.refetch()}>
          {errorWords(query.error)}
        </Plain>
      )
    }
    return (
      <div className="plain" role="status">
        <div className="r-skeleton plain__skeleton" />
        <p>Fetching the block</p>
      </div>
    )
  }

  const still = clip.stillUrl ? <StillFace src={clip.stillUrl} sha256={clip.sha256} /> : <HashFace sha256={clip.sha256} />
  // The kept bytes may be longer than the part that was scored, when the server cut it.
  const range = kept?.trim
  const face = kept ? (
    <VideoFace blob={kept.blob} start={range?.start} end={range?.end} controls={clip.status !== 'processing'} fallback={still} />
  ) : (
    still
  )

  if (clip.status === 'processing') {
    return (
      <Chewing
        step={clip.chewStage ?? 'queued'}
        face={face}
        sha256={clip.sha256}
        clipId={clip.id}
        onAnother={local ? another : undefined}
        notice={query.isError ? 'Lost contact with the server. Still trying.' : null}
      />
    )
  }

  const resumable = clip.status === 'awaiting_upload' && job?.clipId === clip.id
  return (
    <Verdict
      clip={clip}
      config={config}
      face={face}
      reveal={watched.current}
      error={resumable ? run.error : null}
      onAnother={another}
      onRetry={async () => {
        const mine = await keptClip(clip.id)
        if (mine) {
          const again = new File([mine.blob], mine.name, { type: mine.blob.type })
          if (mine.sourceKey) carrySource(again, mine.sourceKey)
          setPendingFile(again)
        }
        letGo()
        router.push('/score')
      }}
      onResume={
        resumable
          ? () => {
              void resume()
              router.push('/score')
            }
          : null
      }
    />
  )
}
