// The sound switch and the pulse the visuals read on each kick. The music itself
// is in techno.ts, loaded the first time someone turns sound on, so no page
// carries it just to show the switch. Off until someone turns it on.

let audio: AudioContext | null = null
let stop: (() => void) | undefined
let level = 0
let lastRead = 0
let playing = false
const listeners = new Set<(on: boolean) => void>()

function set(on: boolean) {
  playing = on
  listeners.forEach((fn) => fn(on))
}

const kicked = () => {
  level = 1
}

/** Starts or stops the loop. Must be called from a click, or browsers block the sound. */
export async function setSound(on: boolean) {
  if (on === playing) return
  set(on)
  if (!on) {
    stop?.()
    stop = undefined
    await audio?.suspend()
    return
  }
  // Made and resumed before anything is waited for, while the click still counts.
  audio ??= new AudioContext()
  const resumed = audio.resume()
  try {
    const [{ startLoop }] = await Promise.all([import('./techno'), resumed])
    // Switched off again, or already started by a second press.
    if (playing && !stop) stop = startLoop(audio, kicked)
  } catch {
    set(false) // no signal to fetch the music with, or the browser refused
  }
}

export const soundOn = () => playing

export function onSound(fn: (on: boolean) => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** 1 on a kick, falling towards 0. Call once per animation frame. */
export function beat(now = performance.now()) {
  const dt = Math.min(0.1, (now - lastRead) / 1000)
  lastRead = now
  level *= Math.pow(0.88, dt * 60)
  return level
}
