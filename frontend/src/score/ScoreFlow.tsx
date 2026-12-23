'use client'
// /score: pick, watch, result. Which screen shows follows from what has
// happened, so the two cannot disagree.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useSearchParams } from 'next/navigation'
import { WaitingScreen } from '@/pwa/WaitingScreen'
import { peekWaiting, useWaiting } from '@/pwa/waiting'
import '@/pwa/pwa.css'
import type { FlowClip } from '@shared/flow.ts'
import { Chewing } from '@/block/Chewing'
import { ClipView } from '@/block/ClipView'
import { HashFace, VideoFace } from '@/block/Face'
import { Verdict } from '@/block/Verdict'
import { useShell } from '@/block/nav'
import { openSignIn } from '@/session/entry'
import { Button } from '@/ui/Button'
import { formatSent, formatSize } from '@/lib/text'
import { takePendingFile } from './pending'
import { Picker } from './Picker'
import { videoTypeOf } from './prepare'
import { probeVideo } from './probe'
import { useConfig } from './queries'
import { takeShared } from './shared'
import { sourceOf } from './sourceKey'
import { hydrateQueue, keptClip, useQueue, type Job, type KeptClip } from './store'
import { TrimScreen, type Picked } from './TrimScreen'
import { discard, feed, resume, resumeSaved, useRun } from './uploader'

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

/** The one clip before signing in is used up. Signing in carries this one on. */
const lockIn = () => openSignIn('lock', { onDone: () => void resume() })

function Stopped({ job, error }: { job: Job; error: string | null }) {
  const config = useConfig()
  const locked = useRun((s) => s.code === 'sign_in_required')
  useEffect(() => {
    if (locked) lockIn()
  }, [locked])
  // undefined while looking; null once it is known this device has no copy.
  const [kept, setKept] = useState<KeptClip | null | undefined>(undefined)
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
        <Button onClick={locked ? lockIn : () => void resume()}>{locked ? 'Lock it in' : 'Try again'}</Button>
        <button type="button" className="plainbtn" onClick={discard}>
          Feed it another
        </button>
      </div>
    )
  }

  // Some browsers (private windows) keep no copy of the video, so there is
  // nothing to resume from. Say so, instead of offering Resume and failing.
  if (kept === null) {
    return (
      <div className="plain">
        <h1 className="r-big">Half eaten</h1>
        <p>This browser didn’t keep a copy of {job.name}, so the upload can’t pick up where it stopped.</p>
        <Button onClick={discard}>Pick it again</Button>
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
  const waiting = useWaiting((s) => s.clip)
  // Shared into the app from the gallery (Android): 1, or failed.
  const shared = params.get('shared')
  const [arriving, setArriving] = useState(shared !== null)
  const taken = useRef(false)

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

  // A shared video is picked up like one dropped in the goo.
  useEffect(() => {
    if (shared === null || taken.current) return
    taken.current = true
    window.history.replaceState(null, '', '/score')
    void takeShared().then(async (file) => {
      await hydrateQueue()
      useQueue.setState({ watching: null })
      if (file) await pick(file)
      else setPickError('That video didn’t arrive. Pick it here.')
      setArriving(false)
      taken.current = false
    })
  }, [shared, pick])

  // A clip waiting for signal shows whether or not there is any yet.
  useEffect(() => {
    void peekWaiting()
  }, [])

  // A clip fed in with no signal, or an upload that lost it, carries on when the
  // connection does. Not from under someone choosing a moment.
  useEffect(() => {
    if (picked || arriving) return
    const go = () => void resumeSaved()
    go()
    window.addEventListener('online', go)
    return () => window.removeEventListener('online', go)
  }, [picked, arriving])

  // Once the upload has a session, the picker's copy is finished with.
  useEffect(() => {
    if ((run.stage === 'uploading' || run.stage === 'finishing') && job) drop()
  }, [run.stage, job, drop])

  const busy = run.stage !== 'idle'
  // A clip sent earlier whose verdict has not been seen comes first.
  const shown = clipId ?? (!busy && !picked && !job && !arriving && !waiting ? watching : null)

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
      <>
        {!online && (
          <p className="nosignal" role="status">
            No signal. We’ll upload this when you’re back online and the app is open.
          </p>
        )}
        <TrimScreen
          key={picked.url}
          picked={picked}
          maxSeconds={config.maxClipSeconds}
          error={run.error}
          onFeed={(trim) => {
            void feed(picked.file, trim, picked.probe?.duration ?? null, config.maxClipBytes, picked.source).then(() => {
              // Held for signal: the waiting screen takes over.
              if (useWaiting.getState().clip && useRun.getState().stage === 'idle') drop()
            })
          }}
          onChange={() => {
            useRun.setState({ error: null })
            drop()
          }}
        />
      </>
    )
  }

  if (waiting) return <WaitingScreen clip={waiting} online={online} error={run.error} onSend={() => void resumeSaved()} onDiscard={discard} />

  if (job && hydrated) return <Stopped job={job} error={run.error} />

  return <Picker onFile={(file) => void pick(file)} reading={reading} maxSeconds={config.maxClipSeconds} error={pickError ?? run.error} />
}
