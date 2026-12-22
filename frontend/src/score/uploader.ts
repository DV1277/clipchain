'use client'
// Feeds a clip to the machine: prepare, upload in pieces, ask for the score.
// It lives outside React, so moving around the site does not stop it, and it
// writes what it needs to IndexedDB, so closing the tab does not lose it. With
// no signal it keeps the clip and sends it when the connection is back.
import { create } from 'zustand'
import { dropWaiting, keepWaiting, peekWaiting, type Waiting } from '@/pwa/waiting'
import { ApiError, completeUpload, getClip, getPartLinks, getUpload, putPart, scoreClip, startUpload } from './api'
import { errorWords } from './errors'
import { prepareClip } from './prepare'
import { forgetClip, hydrateQueue, keepClip, keptClip, useQueue, type Job, type Trim } from './store'
import type { UploadPartLink } from '@shared/flow.ts'

export type RunStage = 'idle' | 'preparing' | 'uploading' | 'finishing'

interface Run {
  stage: RunStage
  sent: number
  total: number
  /** Why the last run stopped, in words. */
  error: string | null
  /** The server's code for it: sign_in_required opens the sign-in sheet. */
  code: string | null
  /** The bytes on screen while the run is going. */
  face: { blob: Blob; trim: Trim | null } | null
}

const idle: Run = { stage: 'idle', sent: 0, total: 0, error: null, code: null, face: null }
export const useRun = create<Run>()(() => idle)

const AT_ONCE = 3
const TRIES = 5
let controller: AbortController | null = null

// The clip whose upload lost the signal, so that it carries on by itself even
// after the app was closed.
const RESUME = 'cc-resume'

function markForResume() {
  const job = useQueue.getState().job
  if (job) localStorage.setItem(RESUME, job.clipId)
}

if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => {
    if (useRun.getState().stage !== 'idle') markForResume()
  })
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (clearTimeout(timer), reject(new ApiError('cancelled', 0))), { once: true })
  })

const backOnline = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (navigator.onLine) return resolve()
    const done = () => resolve()
    window.addEventListener('online', done, { once: true })
    signal.addEventListener('abort', done, { once: true })
  })

/** Worth another go: the network or the server, not a refusal. */
const passing = (err: unknown) => err instanceof ApiError && (err.status === 0 || err.status >= 500 || err.status === 429 || err.status === 403)

async function sendParts(job: Job, blob: Blob, links: UploadPartLink[], held: number[], signal: AbortSignal) {
  const sizeOf = (n: number) => Math.min(job.partSize, blob.size - (n - 1) * job.partSize)
  const done = new Set(held)
  const flying = new Map<number, number>()
  const report = () => {
    const whole = [...done].reduce((sum, n) => sum + sizeOf(n), 0)
    const partial = [...flying.values()].reduce((sum, n) => sum + n, 0)
    useRun.setState({ sent: Math.min(blob.size, whole + partial), total: blob.size })
  }
  report()

  const link = new Map(links.map((l) => [l.partNumber, l]))
  const todo = Array.from({ length: job.partCount }, (_, i) => i + 1).filter((n) => !done.has(n))

  const sendOne = async (n: number) => {
    for (let attempt = 1; ; attempt++) {
      try {
        await backOnline(signal)
        let target = link.get(n)
        // Ask for a new link when there is none or it is about to run out.
        if (!target || Date.parse(target.expiresAt) < Date.now() + 30_000) {
          const fresh = await getPartLinks(job.clipId, [n], signal)
          target = fresh.parts[0]
          link.set(n, target)
        }
        const start = (n - 1) * job.partSize
        await putPart(target.url, blob.slice(start, start + sizeOf(n)), (bytes) => (flying.set(n, bytes), report()), signal)
        flying.delete(n)
        done.add(n)
        report()
        const current = useQueue.getState().job
        if (current?.clipId === job.clipId) useQueue.setState({ job: { ...current, done: [...done] } })
        return
      } catch (err) {
        flying.delete(n)
        report()
        if (signal.aborted || !passing(err) || attempt >= TRIES) throw err
        link.delete(n)
        await wait(800 * 2 ** (attempt - 1) + Math.random() * 400, signal)
      }
    }
  }

  let next = 0
  const lane = async () => {
    while (next < todo.length) await sendOne(todo[next++])
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, todo.length) }, lane))
}

/** Everything after the upload has a session: the parts, then the request to score. */
async function finish(job: Job, blob: Blob, links: UploadPartLink[], held: number[], signal: AbortSignal) {
  if (!job.uploaded) {
    useRun.setState({ stage: 'uploading' })
    await sendParts(job, blob, links, held, signal)
    useRun.setState({ stage: 'finishing' })
    try {
      await completeUpload(job.clipId, signal)
    } catch (err) {
      if (!(err instanceof ApiError && err.code === 'upload_missing')) throw err
      // The server is missing something we counted as sent. Read and send once more.
      const progress = await getUpload(job.clipId, signal)
      await sendParts(job, blob, [], progress.uploadedParts, signal)
      await completeUpload(job.clipId, signal)
    }
    job = { ...job, uploaded: true, done: Array.from({ length: job.partCount }, (_, i) => i + 1) }
    useQueue.setState({ job })
  }
  useRun.setState({ stage: 'finishing' })
  try {
    await scoreClip(
      job.clipId,
      { confirmed: true, trimStart: job.serverTrim?.start ?? null, trimEnd: job.serverTrim?.end ?? null, sourceKey: job.sourceKey },
      signal,
    )
  } catch (err) {
    // An earlier try got through and only its answer was lost.
    if (!(err instanceof ApiError && err.code === 'already_submitted')) throw err
  }
  useQueue.setState({ job: null, watching: job.clipId })
}

async function guard(work: (signal: AbortSignal) => Promise<void>) {
  controller?.abort()
  const mine = (controller = new AbortController())
  try {
    await work(mine.signal)
    if (controller === mine) useRun.setState(idle)
  } catch (err) {
    if (mine.signal.aborted) return
    if (!navigator.onLine) markForResume()
    useRun.setState({ ...idle, error: errorWords(err), code: err instanceof ApiError ? err.code : null })
  }
}

/** Everything after the clip is ready: a session, then the upload. */
async function send(clip: Waiting, signal: AbortSignal) {
  const trim = clip.serverTrim
  useRun.setState({ stage: 'uploading', sent: 0, total: clip.blob.size, face: { blob: clip.blob, trim } })
  const session = await startUpload({ contentType: clip.type, size: clip.blob.size, durationSeconds: clip.duration }, signal)
  const job: Job = {
    sourceKey: clip.sourceKey,
    clipId: session.clipId,
    name: clip.name,
    size: clip.blob.size,
    type: clip.type,
    partSize: session.partSize,
    partCount: session.partCount,
    done: [],
    serverTrim: clip.serverTrim,
    uploaded: false,
  }
  await keepClip({ clipId: job.clipId, blob: clip.blob, name: clip.name, trim, sourceKey: clip.sourceKey })
  useQueue.setState({ job })
  await dropWaiting()
  await finish(job, clip.blob, session.parts, [], signal)
}

export function feed(file: File, trim: Trim | null, duration: number | null, maxBytes: number, source: Promise<string | null>) {
  return guard(async (signal) => {
    useRun.setState({ ...idle, stage: 'preparing', face: { blob: file, trim } })
    useQueue.setState({ job: null, watching: null })
    await dropWaiting()
    const ready = await prepareClip(file, trim, maxBytes, signal)
    if (signal.aborted) return
    const clip: Waiting = {
      blob: ready.blob,
      name: file.name,
      type: ready.type,
      serverTrim: ready.serverTrim,
      duration: ready.serverTrim || !trim ? duration : trim.end - trim.start,
      sourceKey: await source,
    }
    if (!navigator.onLine) return keepWaiting(clip)
    try {
      await send(clip, signal)
    } catch (err) {
      // The signal went before there was anything to resume.
      if (signal.aborted || navigator.onLine || useQueue.getState().job) throw err
      await keepWaiting(clip)
    }
  })
}

let resuming: Promise<void> | null = null

/** One window at a time, so a saved clip is not sent twice. */
const alone = (work: () => Promise<void>) =>
  navigator.locks
    ? navigator.locks.request('clipchain-send', { ifAvailable: true }, async (lock) => {
        if (lock) await work()
      })
    : work()

/** The connection is back: sends the clip that waited, or carries on the upload that lost it. */
export function resumeSaved() {
  resuming ??= (async () => {
    if (!navigator.onLine || useRun.getState().stage !== 'idle') return
    await alone(async () => {
      await hydrateQueue()
      if (await peekWaiting()) {
        await guard(async (signal) => {
          const clip = await peekWaiting()
          if (!clip || signal.aborted) return
          useRun.setState({ ...idle, stage: 'uploading', total: clip.blob.size, face: { blob: clip.blob, trim: clip.serverTrim } })
          useQueue.setState({ job: null, watching: null })
          await send(clip, signal)
        })
        return
      }
      const job = useQueue.getState().job
      const marked = localStorage.getItem(RESUME)
      localStorage.removeItem(RESUME)
      if (job && marked === job.clipId) await resume()
    })
  })().finally(() => {
    resuming = null
  })
  return resuming
}

/** Picks up the unfinished upload from where the server says it got to. */
export function resume() {
  return guard(async (signal) => {
    await hydrateQueue()
    const job = useQueue.getState().job
    if (!job) return
    useRun.setState({ ...idle, stage: 'uploading', total: job.size })
    const kept = await keptClip(job.clipId)

    // It may have been sent already, from here or from another tab.
    const clip = await getClip(job.clipId).catch((err) => {
      if (err instanceof ApiError && err.code === 'not_found') return null
      throw err
    })
    if (clip && clip.status !== 'awaiting_upload') {
      useQueue.setState({ job: null, watching: job.clipId })
      return
    }
    const expired = () => {
      useQueue.setState({ job: null })
      return new ApiError('upload_expired', 404)
    }
    if (!clip) throw expired()

    if (job.uploaded) return finish(job, new Blob(), [], job.done, signal)
    if (!kept) {
      useQueue.setState({ job: null })
      throw new ApiError('local_copy_gone', 410)
    }
    useRun.setState({ face: { blob: kept.blob, trim: kept.trim } })
    const progress = await getUpload(job.clipId, signal).catch((err) => {
      if (err instanceof ApiError && err.status === 404) throw expired()
      throw err
    })
    await finish({ ...job, uploaded: progress.complete }, kept.blob, [], progress.uploadedParts, signal)
  })
}

/** Stops the run and forgets the unfinished upload. */
export function discard() {
  controller?.abort()
  controller = null
  useRun.setState(idle)
  useQueue.setState({ job: null, watching: null })
  void dropWaiting()
  void forgetClip()
}
