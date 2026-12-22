// Makes, in the browser, the small copy of a clip that the scoring models watch.
// A phone does this in seconds with its video hardware, which takes minutes on
// the server, and the upload becomes about ten times smaller.
//
// The server gets this copy instead of the original. It still checks it, takes
// its own fingerprint and removes metadata again, because nothing a browser
// sends can be trusted. When anything here fails or is not supported, the
// original is uploaded and the server converts it the slow way.
//
// Keep the numbers in step with backend/src/scoring/proxy.js.

const MIN_SIDE = 360
const MAX_RATIO = 2.35
const MAX_FPS = 30
const BITRATE = 1_200_000 // the server's copy is at most 1.5 Mbps; this leaves room under Gemini's size limit
const MAX_BYTES = 14 * 1024 * 1024
const TIME_LIMIT_MS = 90_000 // past this the server is faster, so give up and send the original

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
const evenUp = (n: number) => Math.ceil(n / 2) * 2

/** Same as proxySize() on the server. */
export function proxySize(width: number, height: number) {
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

export interface ShrinkOptions {
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

/** The small MP4, or null when the original should be uploaded instead. */
export async function shrinkClip(file: File, { onProgress, signal }: ShrinkOptions = {}): Promise<Blob | null> {
  if (typeof window === 'undefined' || typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') return null
  const started = performance.now()
  let input: import('mediabunny').Input | null = null
  try {
    const mb = await import('mediabunny')
    input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS })
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) return null

    // Display size: rotation applied and pixels made square.
    const size = proxySize(await track.getDisplayWidth(), await track.getDisplayHeight())
    // Very small or very long and thin videos need black bars, which the server adds.
    if (size.canvasWidth !== size.width || size.canvasHeight !== size.height) return null

    const fps = (await track.computePacketStats(100)).averagePacketRate
    const quality = new mb.Quality({ bitrate: BITRATE })
    const frameRate = Number.isFinite(fps) && fps > MAX_FPS + 0.5 ? MAX_FPS : undefined
    if (!(await mb.canEncodeVideo('avc', { width: size.width, height: size.height, quality, frameRate }))) return null

    const output = new mb.Output({
      format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }),
      target: new mb.BufferTarget(),
    })
    const conversion = await mb.Conversion.init({
      input,
      output,
      tracks: 'primary',
      video: {
        width: size.width,
        height: size.height,
        fit: 'fill', // the size above already keeps the shape, give or take a pixel of rounding
        codec: 'avc',
        quality,
        frameRate,
        allowTransformationMetadata: false, // the server only takes upright pictures
        forceTranscode: true,
      },
      // Sound is copied when the MP4 can hold it, otherwise converted or dropped.
      // The server converts it again either way.
      tags: {}, // no location, device or title
      showWarnings: false,
    })
    if (!conversion.isValid || conversion.discardedTracks.some((d) => d.track.type === 'video')) return null

    if (onProgress) conversion.onProgress = onProgress
    const cancel = () => void conversion.cancel()
    signal?.addEventListener('abort', cancel, { once: true })
    const timer = setTimeout(cancel, Math.max(1, TIME_LIMIT_MS - (performance.now() - started)))
    try {
      await conversion.execute()
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
    }

    const buffer = output.target.buffer
    if (!buffer || buffer.byteLength === 0 || buffer.byteLength > MAX_BYTES) return null
    return new Blob([buffer], { type: 'video/mp4' })
  } catch (err) {
    if (signal?.aborted) throw err
    console.warn('[clipchain] could not shrink the clip in the browser, sending the original:', err)
    return null
  } finally {
    input?.dispose()
  }
}
