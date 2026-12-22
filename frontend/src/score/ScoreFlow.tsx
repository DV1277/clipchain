'use client'
// /score: pick, watch, result. Which screen shows follows from what has
// happened, so the two cannot disagree.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useSearchParams } from 'next/navigation'
import type { FlowClip } from '@shared/flow.ts'
import { Chewing } from '@/block/Chewing'
import { ClipView } from '@/block/ClipView'
import { HashFace, VideoFace } from '@/block/Face'
import { Verdict } from '@/block/Verdict'
import { useShell } from '@/block/nav'
import { Button } from '@/ui/Button'
import { formatSent, formatSize } from '@/lib/text'
import { takePendingFile } from './pending'
import { Picker } from './Picker'
import { videoTypeOf } from './prepare'
import { probeVideo } from './probe'
import { useConfig } from './queries'
import { sourceOf } from './sourceKey'
import { hydrateQueue, keptClip, useQueue, type Job, type KeptClip } from './store'
import { TrimScreen, type Picked } from './TrimScreen'
import { discard, feed, resume, useRun } from './uploader'

const useOnline = () =>
  useSyncExternalStore(
    (change) => {
      window.addEventListener('online', change)
      window.addEventListener('offline', change)
      return () => {
        window.removeEventListener('online', change)
        window.removeEventListener('offline', change)
      }
    },
    () => navigator.onLine,
    () => true,
  )

/** An upload that stopped part way, drawn like any other way a clip can end. */
const halfClip = (clipId: string): FlowClip => ({
  id: clipId,
  createdAt: new Date().toISOString(),
  title: null,
  titleSource: null,
  category: null,
  location: null,
  demo: false,
  status: 'awaiting_upload',
  stages: { storage: 'pending', fingerprint: 'pending', twelvelabs: 'pending', gemini: 'pending', scoring: 'pending' },
  durationSeconds: null,
  sha256: null,
  score: null,
  receipt: null,
  payout: null,
  claim: null,
  duplicate: null,
  message: null,
  isOwner: true,
  chewStage: null,
  trim: null,
  stillUrl: null,
})

function Stopped({ job, error }: { job: Job; error: string | null }) {
  const config = useConfig()
  const [kept, setKept] = useState<KeptClip | null>(null)
  useEffect(() => {
    void keptClip(job.clipId).then(setKept)
  }, [job.clipId])
  const still = <HashFace sha256={null} />
  const sent = Math.min(job.size, job.done.length * job.partSize)

  // Everything is up and only the request to score it failed.
  if (job.uploaded) {
    return (
      <div className="plain">
        <h1 className="r-big">Not started</h1>
        <p>Your clip is up, but the machine hasn’t started on it.</p>
        {error && <p role="alert">{error}</p>}
        <Button onClick={() => void resume()}>Try again</Button>
        <button type="button" className="plainbtn" onClick={discard}>
          Feed it another
        </button>
      </div>
    )
  }

  return (
    <Verdict
      clip={halfClip(job.clipId)}
      config={config}
      face={kept ? <VideoFace blob={kept.blob} fallback={still} /> : still}
      note={sent > 0 ? `${job.name}. ${formatSent(sent, job.size)} sent.` : job.name}
      error={error}
      onAnother={discard}
      onRetry={() => void resume()}
      onResume={() => void resume()}
    />
  )
}

export function ScoreFlow() {
  const params = useSearchParams()
  const clipId = params.get('clip')
  const config = useConfig()
  const run = useRun()
  const job = useQueue((s) => s.job)
  const watching = useQueue((s) => s.watching)
  const hydrated = useQueue((s) => s.hydrated)
  const online = useOnline()
  const [picked, setPicked] = useState<Picked | null>(null)
  const [reading, setReading] = useState(false)
  const [pickError, setPickError] = useState<string | null>(null)
  const latest = useRef(0)

  useEffect(() => {
    void hydrateQueue().then(async () => {
      if (process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_API_MOCK === '1') {
        if (new URLSearchParams(window.location.search).get('mock') === 'awaiting-upload') {
          const { seedHalfUpload } = await import('./mock')
          await seedHalfUpload()
        }
      }
    })
  }, [])

  const drop = useCallback(() => {
    setPicked((old) => {
      if (old) URL.revokeObjectURL(old.url)
      return null
    })
  }, [])

  const pick = useCallback(
    async (file: File) => {
      const mine = ++latest.current
      setPickError(null)
      useRun.setState({ error: null })
      if (!videoTypeOf(file)) return setPickError('The machine can’t take that file. Pick an MP4, MOV or WebM video.')
      if (file.size === 0) return setPickError('That file is empty. Pick another.')
      setReading(true)
      const url = URL.createObjectURL(file)
      const probe = await probeVideo(url)
      if (mine !== latest.current) return URL.revokeObjectURL(url)
      setReading(false)
      if (!probe && file.size > config.maxClipBytes) {
        URL.revokeObjectURL(url)
        return setPickError(
          `${file.name} is ${formatSize(file.size)}. The limit is ${formatSize(config.maxClipBytes)}, and this browser can’t trim it. Shorten it in your gallery first.`,
        )
      }
      setPicked({ file, url, probe, source: sourceOf(file) })
    },
    [config.maxClipBytes],
  )

  // A video handed over from the landing page, or sent back by "Try again".
  useEffect(() => {
    if (clipId) return
    const file = takePendingFile()
    if (file) void pick(file)
  }, [clipId, pick])

  // Once the upload has a session, the picker's copy is finished with.
  useEffect(() => {
    if ((run.stage === 'uploading' || run.stage === 'finishing') && job) drop()
  }, [run.stage, job, drop])

  const busy = run.stage !== 'idle'
  // A clip sent earlier whose verdict has not been seen comes first.
  const shown = clipId ?? (!busy && !picked && !job ? watching : null)

  useEffect(() => {
    if (!clipId && shown) window.history.replaceState(null, '', `/score?clip=${encodeURIComponent(shown)}`)
  }, [clipId, shown])

  useEffect(() => {
    if (!shown) useShell.setState({ verdict: false })
  }, [shown])

  if (shown) return <ClipView key={shown} id={shown} local />

  if (busy) {
    const still = <HashFace sha256={null} />
    return (
      <Chewing
        step={run.stage as Exclude<typeof run.stage, 'idle'>}
        sent={run.sent}
        total={run.total}
        face={run.face ? <VideoFace blob={run.face.blob} start={run.face.trim?.start} controls={false} fallback={still} /> : still}
        sha256={null}
        clipId={null}
        onCancel={() => {
          discard()
          drop()
        }}
        notice={online ? null : 'No signal. It carries on when you’re back.'}
      />
    )
  }

  if (picked) {
    return (
      <TrimScreen
        key={picked.url}
        picked={picked}
        maxSeconds={config.maxClipSeconds}
        error={run.error}
        onFeed={(trim) => void feed(picked.file, trim, picked.probe?.duration ?? null, config.maxClipBytes, picked.source)}
        onChange={() => {
          useRun.setState({ error: null })
          drop()
        }}
      />
    )
  }

  if (job && hydrated) return <Stopped job={job} error={run.error} />

  return <Picker onFile={(file) => void pick(file)} reading={reading} maxSeconds={config.maxClipSeconds} error={pickError ?? run.error} />
}
