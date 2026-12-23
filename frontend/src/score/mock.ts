// Development only: the contract in shared/flow.ts, faked in the browser, so
// the screens can be built without a backend. Turned on by
// NEXT_PUBLIC_API_MOCK=1 and never part of a production build.
//
//   ?mock=scored-rare     how the next clip ends (also any other sample name)
//   ?mock=duplicate-source the same video, or a part of it, fed in again
//   ?mock=awaiting-upload an unfinished upload, ready to resume
//   ?mock=processing      stays in the middle of chewing
//   &speed=slow           a slow connection and slow stages
import type { ChewStage, FlowClip, UploadPartLink, UploadProgress } from '@shared/flow.ts'
import { sampleClip, SAMPLE_NAMES, type SampleName } from '@/block/samples'
import { ApiError } from './api'
import { DEFAULT_CONFIG } from '@/block/defaults'
import { keepClip, useQueue } from './store'

const MARKER = 'clipchain-mock-api'
const PART = 8 * 1024 * 1024

interface MockClip {
  size: number
  parts: number[]
  completed: boolean
  scoredAt: number | null
  outcome: SampleName
  slow: boolean
}

const query = () => new URLSearchParams(window.location.search)
const isName = (v: string | null): v is SampleName => (SAMPLE_NAMES as readonly string[]).includes(v ?? '')

function asked(): SampleName {
  const name = query().get('mock') ?? sessionStorage.getItem(MARKER + ':asked')
  if (isName(name)) {
    sessionStorage.setItem(MARKER + ':asked', name)
    return name
  }
  return 'scored-rare'
}

const load = (): Record<string, MockClip> => JSON.parse(localStorage.getItem(MARKER) ?? '{}')
const save = (clips: Record<string, MockClip>) => localStorage.setItem(MARKER, JSON.stringify(clips))

const links = (clipId: string, numbers: number[]): UploadPartLink[] =>
  numbers.map((partNumber) => ({ partNumber, url: `mock:${clipId}/${partNumber}`, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() }))

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function view(clipId: string, clip: MockClip): FlowClip {
  if (clip.scoredAt === null) return sampleClip('awaiting-upload', clipId)
  const step = clip.slow ? 40_000 : 3000
  const stage: ChewStage[] = ['reading_frames', 'hunting_copies', 'weighing_odds']
  const at = Math.floor((Date.now() - clip.scoredAt) / step)
  if (clip.outcome !== 'processing' && at >= stage.length) return sampleClip(clip.outcome, clipId)
  return {
    ...sampleClip('processing', clipId),
    chewStage: stage[Math.min(at, clip.outcome === 'processing' ? 1 : 2)],
    stillUrl: null,
  }
}

/** For /score?mock=awaiting-upload: a job half way up, so Resume can be tried. */
export async function seedHalfUpload() {
  const clipId = '00000000-0000-4000-8000-00000000ea7e'
  const size = 3 * PART - 1000
  const clips = load()
  clips[clipId] = { size, parts: [1], completed: false, scoredAt: null, outcome: 'scored-rare', slow: query().get('speed') === 'slow' }
  save(clips)
  const blob = new Blob([new Uint8Array(size)], { type: 'video/mp4' })
  await keepClip({ clipId, blob, name: 'IMG_2041.MOV', trim: null, sourceKey: null })
  useQueue.setState({
    job: { clipId, name: 'IMG_2041.MOV', size, type: 'video/mp4', partSize: PART, partCount: 3, done: [1], serverTrim: null, sourceKey: null, uploaded: false },
    watching: null,
  })
}

export async function mockRequest(path: string, body?: unknown): Promise<unknown> {
  await pause(120)
  const clips = load()
  const input = body as Record<string, never> | undefined
  const [, area, clipId, action] = path.split('/')
  const found = clipId ? clips[clipId] : undefined

  if (area === 'config') return DEFAULT_CONFIG
  if (area === 'feedback') return { ok: true }

  if (area === 'uploads' && !clipId) {
    const id = crypto.randomUUID()
    const size = Number(input?.size)
    const partCount = Math.ceil(size / PART)
    clips[id] = { size, parts: [], completed: false, scoredAt: null, outcome: asked(), slow: query().get('speed') === 'slow' }
    save(clips)
    return { clipId: id, partSize: PART, partCount, parts: links(id, Array.from({ length: partCount }, (_, i) => i + 1)) }
  }

  if (area === 'uploads') {
    if (!found) throw new ApiError('not_found', 404)
    const partCount = Math.ceil(found.size / PART)
    if (action === 'parts') return { parts: links(clipId, input?.partNumbers ?? []) }
    if (action === 'complete') {
      if (found.parts.length < partCount) throw new ApiError('upload_missing', 409)
      found.completed = true
      save(clips)
      return { clipId, size: found.size }
    }
    return { clipId, size: found.size, partSize: PART, partCount, uploadedParts: found.parts, complete: found.completed } satisfies UploadProgress
  }

  if (area === 'clips' && action === 'score') {
    if (!found) throw new ApiError('not_found', 404)
    if (found.scoredAt !== null) throw new ApiError('already_submitted', 409)
    found.scoredAt = Date.now()
    save(clips)
    return view(clipId, found)
  }

  if (area === 'clips') {
    if (found) return view(clipId, found)
    if (clipId.endsWith('404')) throw new ApiError('not_found', 404)
    const named = clipId.replace(/^mock-/, '')
    return sampleClip(isName(named) ? named : asked(), clipId)
  }

  throw new ApiError('not_found', 404)
}

/** About 6 MB a second per part, or a twentieth of that with &speed=slow. */
export async function mockPut(url: string, part: Blob, onSent: (bytes: number) => void, signal: AbortSignal) {
  const [clipId, n] = url.slice('mock:'.length).split('/')
  const rate = load()[clipId]?.slow ? 300_000 : 6_000_000
  const steps = Math.max(4, Math.ceil(part.size / (rate / 8)))
  for (let i = 1; i <= steps; i++) {
    await pause(125)
    if (signal.aborted) throw new ApiError('cancelled', 0)
    if (!navigator.onLine) throw new ApiError('upload_failed', 0)
    onSent((part.size * i) / steps)
  }
  const clips = load()
  const clip = clips[clipId]
  if (clip && !clip.parts.includes(Number(n))) clip.parts.push(Number(n))
  save(clips)
}
