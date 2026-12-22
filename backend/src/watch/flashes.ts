// Finds flashing that could set off a seizure, so Watch never autoplays it. Not
// a certified test (WCAG's flash thresholds also look at colour and screen
// area); it leans towards marking a clip.
import { ffmpeg, inputArgs, threads } from '../scoring/media.ts';

const FPS = 60; // flashes are dangerous up to about 60 Hz; slower video repeats frames
const GRID = 8; // the picture as 8 x 8 tiles of average brightness
const CELLS = GRID * GRID;
const SWING = 0.1; // change in relative luminance that counts
const DARK = 0.8; // and the darker side of it must be below this
const MAX_SWINGS = 3; // more than this in any one second is flashing
const MIN_CELLS = 8; // in at least an eighth of the picture

// `frames` is raw grey frames, CELLS bytes each.
function isFlashing(frames: Buffer, fps = FPS): boolean {
  const total = Math.floor(frames.length / CELLS);
  const luminance = new Float64Array(256).map((_, v) => (v / 255) ** 2.2);
  const windows = new Int16Array(total); // per starting frame: tiles that flash
  for (let cell = 0; cell < CELLS; cell++) {
    const swings: number[] = []; // frame numbers
    let low = luminance[frames[cell] ?? 0];
    let high = low;
    let rising: boolean | null = null;
    for (let i = 1; i < total; i++) {
      const value = luminance[frames[i * CELLS + cell]];
      // A swing is a change of SWING from the last turning point, the other way.
      if (rising !== true && value - low >= SWING && low < DARK) {
        swings.push(i);
        rising = true;
        high = value;
      } else if (rising !== false && high - value >= SWING && value < DARK) {
        swings.push(i);
        rising = false;
        low = value;
      }
      if (rising === true) high = Math.max(high, value);
      else if (rising === false) low = Math.min(low, value);
      else { low = Math.min(low, value); high = Math.max(high, value); }
    }
    // Mark every one-second window in which this tile swings too often.
    let marked = -1;
    for (let i = MAX_SWINGS; i < swings.length; i++) {
      // Windows that start in (last - fps, first] hold swings first..last.
      const first = swings[i - MAX_SWINGS];
      const last = swings[i];
      if (last - first >= fps) continue;
      for (let start = Math.max(marked + 1, last - fps + 1, 0); start <= first; start++) {
        windows[start] += 1;
        marked = start;
      }
    }
  }
  return windows.some((cells) => cells >= MIN_CELLS);
}

async function detectFlashes(filePath: string): Promise<boolean> {
  const frames: Buffer = await ffmpeg([
    ...threads, ...inputArgs(filePath), '-map', '0:V:0', '-an', '-sn', '-dn',
    '-vf', `fps=${FPS},scale=${GRID}:${GRID}:flags=area,format=gray`,
    '-t', '75', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1',
  ], { timeoutMs: 2 * 60_000, encoding: 'buffer', maxBuffer: 2 * 1024 * 1024 } as any) as Buffer;
  if (frames.length < CELLS) throw new Error('no frames to check for flashing');
  return isFlashing(frames);
}

export { detectFlashes, isFlashing };
