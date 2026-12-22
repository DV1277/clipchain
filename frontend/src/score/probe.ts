// Reads a picked video in the browser: its length and size, and still frames
// for the trim strip. All on the device; nothing is sent.

export interface Probe {
  duration: number
  width: number
  height: number
}

const openVideo = (url: string) => {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  video.src = url
  // iOS does not start reading a video that is not on the page without this.
  video.load()
  return video
}

const once = (video: HTMLVideoElement, event: string, ms: number) =>
  new Promise<boolean>((resolve) => {
    const finish = (ok: boolean) => {
      clearTimeout(timer)
      video.removeEventListener(event, yes)
      video.removeEventListener('error', no)
      resolve(ok)
    }
    const yes = () => finish(true)
    const no = () => finish(false)
    // A hidden page may not load media at all, so only time spent visible counts.
    const late = () => {
      if (document.hidden) timer = setTimeout(late, ms)
      else finish(false)
    }
    let timer = setTimeout(late, ms)
    video.addEventListener(event, yes)
    video.addEventListener('error', no)
  })

/** Null when this browser cannot play the format. */
export async function probeVideo(url: string): Promise<Probe | null> {
  const video = openVideo(url)
  if (!(await once(video, 'loadedmetadata', 15_000))) return null
  const { duration, videoWidth, videoHeight } = video
  video.removeAttribute('src')
  video.load()
  // No picture or no length means it cannot be trimmed here.
  return Number.isFinite(duration) && duration > 0 && videoWidth > 0 ? { duration, width: videoWidth, height: videoHeight } : null
}

/** Draws `count` frames, spread along the clip, handing each over as it is ready. */
export async function readFrames(url: string, duration: number, count: number, onFrame: (index: number, image: string) => void, signal: AbortSignal) {
  const video = openVideo(url)
  if (!(await once(video, 'loadeddata', 15_000))) return
  const canvas = document.createElement('canvas')
  canvas.height = 128
  canvas.width = Math.max(1, Math.round((128 * video.videoWidth) / video.videoHeight))
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  for (let i = 0; i < count && !signal.aborted; i++) {
    const done = once(video, 'seeked', 4000)
    video.currentTime = ((i + 0.5) * duration) / count
    if (!(await done)) continue
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    onFrame(i, canvas.toDataURL('image/jpeg', 0.6))
  }
  video.removeAttribute('src')
  video.load()
}
