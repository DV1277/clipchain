// A 132 BPM techno loop made from oscillators and noise, with no audio files.
// Loaded by beat.ts when the sound is first turned on.

const BPM = 132
const STEP = 60 / BPM / 4
const ACID = [0, 0, 12, 0, 3, 0, 0, 10, 0, 0, 12, 15, 0, 3, 7, 0]

type Ctx = AudioContext & { out: GainNode; noise: AudioBuffer }

/** Adds the volume, the compressor and the noise to the context, once. */
function rig(audio: AudioContext): Ctx {
  const c = audio as Ctx
  if (c.out) return c
  c.out = c.createGain()
  c.out.gain.value = 0.5
  c.out.connect(c.createDynamicsCompressor()).connect(c.destination)
  c.noise = c.createBuffer(1, 4410, 44100)
  const data = c.noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  return c
}

function kick(c: Ctx, t: number, onKick: () => void) {
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.frequency.setValueAtTime(165, t)
  osc.frequency.exponentialRampToValueAtTime(42, t + 0.11)
  gain.gain.setValueAtTime(0.95, t)
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34)
  osc.connect(gain).connect(c.out)
  osc.start(t)
  osc.stop(t + 0.36)
  setTimeout(onKick, Math.max(0, (t - c.currentTime) * 1000))
}

function hat(c: Ctx, t: number, volume: number) {
  const src = c.createBufferSource()
  const filter = c.createBiquadFilter()
  const gain = c.createGain()
  src.buffer = c.noise
  filter.type = 'highpass'
  filter.frequency.value = 8200
  gain.gain.setValueAtTime(volume, t)
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.05)
  src.connect(filter).connect(gain).connect(c.out)
  src.start(t)
  src.stop(t + 0.06)
}

function acid(c: Ctx, t: number, note: number, accent: boolean) {
  const osc = c.createOscillator()
  const filter = c.createBiquadFilter()
  const gain = c.createGain()
  osc.type = 'sawtooth'
  osc.frequency.value = 55 * 2 ** (note / 12)
  filter.type = 'lowpass'
  filter.Q.value = 17
  filter.frequency.setValueAtTime(accent ? 2300 : 900, t)
  filter.frequency.exponentialRampToValueAtTime(140, t + 0.17)
  gain.gain.setValueAtTime(0.2, t)
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.19)
  osc.connect(filter).connect(gain).connect(c.out)
  osc.start(t)
  osc.stop(t + 0.2)
}

/** Plays on a running context until the returned function is called. `onKick` fires as each kick sounds. */
export function startLoop(audio: AudioContext, onKick: () => void): () => void {
  const c = rig(audio)
  let n = 0
  let t = c.currentTime + 0.06
  const timer = setInterval(() => {
    while (t < c.currentTime + 0.2) {
      const k = n % 16
      if (k % 4 === 0) kick(c, t, onKick)
      if (k % 4 === 2) hat(c, t, 0.28)
      else if (k % 2) hat(c, t, 0.07)
      if (k % 4 !== 0 || k === 12) acid(c, t, ACID[k] - (n % 64 > 47 ? 2 : 0), k % 3 === 2)
      t += STEP
      n++
    }
  }, 60)
  return () => clearInterval(timer)
}
