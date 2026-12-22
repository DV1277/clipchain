// Gets a picked clip ready to send: cut to the chosen moment and, when the
// phone can, made into the small copy the judges watch. A phone does this in
// seconds with its video hardware, and the upload becomes about ten times
// smaller. When it cannot, the whole file goes up with the trim points and the
// server does the work. Mediabunny (MPL-2.0) is only loaded here.
//
// Nothing a browser sends is trusted: the server measures, fingerprints and
// removes metadata again. Keep the numbers in step with backend/src/scoring/proxy.ts.
import type { VideoType } from '@shared/flow.ts'
import { ApiError } from './api'
import type { Trim } from './store'

const MIN_SIDE = 360
const MAX_RATIO = 2.35
const MAX_FPS = 30
const BITRATE = 1_200_000
const MAX_COPY_BYTES = 14 * 1024 * 1024
const TIME_LIMIT_MS = 90_000 // past this the server is faster

const TYPES: VideoType[] = ['video/mp4', 'video/quicktime', 'video/webm']
const BY_EXTENSION: Record<string, VideoType> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }

/** Some phones and Windows browsers leave file.type empty. Null when unsupported. */
export function videoTypeOf(file: { type: string; name: string }): VideoType | null {
  if ((TYPES as string[]).includes(file.type)) return file.type as VideoType
  return BY_EXTENSION[file.name.split('.').pop()?.toLowerCase() ?? ''] ?? null
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
const evenUp = (n: number) => Math.ceil(n / 2) * 2

/** Same as proxySize() on the server. */
function proxySize(width: number, height: number) {
  const long = Math.max(width, height)
  const short = Math.min(width, height)
  const scale = Math.min(1280 / long, 720 / short, Math.max(1, MIN_SIDE / short))
  const w = even(width * scale)
  const h = even(height * scale)
  return {
    width: w,
    height: h,
    canvasWidth: evenUp(Math.max(w, MIN_SIDE, h / MAX_RATIO)),
    canvasHeight: evenUp(Math.max(h, MIN_SIDE, w / MAX_RATIO)),
  }
}

type Mediabunny = typeof import('./mediabunny')

/** One conversion to MP4, or null when this browser cannot do it. */
async function convert(file: Blob, trim: Trim | null, small: boolean, signal: AbortSignal): Promise<Blob | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') {
    // Cutting without re-encoding still works without these.
    if (small) return null
  }
  let input: InstanceType<Mediabunny['Input']> | null = null
  try {
    const mb = await import('./mediabunny')
    input = new mb.Input({ source: new mb.BlobSource(file), formats: [mb.MP4, mb.QTFF, mb.WEBM, mb.MATROSKA] })
    const track = await input.getPrimaryVideoTrack()
    if (!track) return null

    let video: Record<string, unknown> | undefined
    if (small) {
      if (!(await track.canDecode())) return null
      // Display size: rotation applied and pixels made square.
      const size = proxySize(await track.getDisplayWidth(), await track.getDisplayHeight())
      // Very small or very long and thin videos need black bars, which the server adds.
      if (size.canvasWidth !== size.width || size.canvasHeight !== size.height) return null
      const fps = (await track.computePacketStats(100)).averagePacketRate
      const quality = new mb.Quality({ bitrate: BITRATE })
      const frameRate = Number.isFinite(fps) && fps > MAX_FPS + 0.5 ? MAX_FPS : undefined
      if (!(await mb.canEncodeVideo('avc', { width: size.width, height: size.height, quality, frameRate }))) return null
      video = {
        width: size.width,
        height: size.height,
        fit: 'fill', // the size above already keeps the shape
        codec: 'avc',
        quality,
        frameRate,
        allowTransformationMetadata: false, // the server only takes upright pictures
        forceTranscode: true,
      }
    }

    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() })
    const conversion = await mb.Conversion.init({
      input,
      output,
      tracks: 'primary',
      video,
      trim: trim ?? undefined,
      tags: {}, // no location, device or title
      showWarnings: false,
    })
    if (!conversion.isValid || conversion.discardedTracks.some((d) => d.track.type === 'video')) return null

    const cancel = () => void conversion.cancel()
    signal.addEventListener('abort', cancel, { once: true })
    const timer = setTimeout(cancel, TIME_LIMIT_MS)
    try {
      await conversion.execute()
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
    }
    const buffer = output.target.buffer
    return buffer && buffer.byteLength > 0 ? new Blob([buffer], { type: 'video/mp4' }) : null
  } catch (err) {
    if (signal.aborted) throw err
    console.warn('[clipchain] could not prepare the clip in the browser:', err)
    return null
  } finally {
    input?.dispose()
  }
}

export interface Prepared {
  blob: Blob
  type: VideoType
  /** For the server to cut. Null when the bytes are already the chosen moment. */
  serverTrim: Trim | null
}

export async function prepareClip(file: File, trim: Trim | null, maxBytes: number, signal: AbortSignal): Promise<Prepared> {
  const small = await convert(file, trim, true, signal)
  if (small && small.size <= Math.min(MAX_COPY_BYTES, maxBytes)) return { blob: small, type: 'video/mp4', serverTrim: null }
  if (trim) {
    const cut = await convert(file, trim, false, signal)
    if (cut && cut.size <= maxBytes) return { blob: cut, type: 'video/mp4', serverTrim: null }
  }
  if (file.size > maxBytes) throw new ApiError('clip_too_large', 413)
  return { blob: file, type: videoTypeOf(file) ?? 'video/mp4', serverTrim: trim }
}
