// Test videos, made as they are needed with the backend's ffmpeg. Each is a
// grid of random grey blocks that changes every second, so no two look alike to
// the duplicate check. Nothing from eval/ or anywhere else is used.
import { execFileSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { ROOT, STATE } from './env.ts'

const ffmpeg: string = createRequire(path.join(ROOT, 'backend/package.json'))('ffmpeg-static')

/** What the fake judges will say. Only holds when the browser sends the file untouched. */
export type Want = 'rare' | 'common' | 'conflict' | 'single'

interface Options {
  seconds?: number
  want?: Want
  name?: string
}

export function makeVideo({ seconds = 4, want, name }: Options = {}): string {
  const dir = path.join(STATE, 'videos')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${name ?? 'clip'}-${randomUUID().slice(0, 8)}.mp4`)
  execFileSync(
    ffmpeg,
    [
      '-v', 'error', '-y',
      '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', '16x9', '-r', '1', '-i', 'pipe:0',
      '-vf', 'scale=640:360:flags=neighbor,fps=24,format=yuv420p',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '24', '-movflags', '+faststart',
      file,
    ],
    { input: randomBytes(16 * 9 * seconds) },
  )
  if (want) execFileSync(process.execPath, [path.join(import.meta.dirname, 'verdict.ts'), file, want], { cwd: ROOT, stdio: 'pipe' })
  return file
}

/** A file with a video's name and no video in it. */
export function makeNotAVideo(): string {
  const dir = path.join(STATE, 'videos')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `notes-${randomUUID().slice(0, 8)}.mp4`)
  fs.writeFileSync(file, `This is a text file renamed to .mp4.\n${randomBytes(2000).toString('base64')}\n`)
  return file
}

/** A valid video large enough to go up in several 8 MB pieces. */
export function makeLargeVideo(seconds = 6): string {
  const dir = path.join(STATE, 'videos')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `large-${randomUUID().slice(0, 8)}.mp4`)
  // Noise does not compress, so the size follows the bit rate.
  execFileSync(ffmpeg, [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', `nullsrc=s=640x360:r=24:d=${seconds},geq=random(1)*255:128:128`,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-b:v', '30M', '-minrate', '30M', '-maxrate', '30M', '-bufsize', '30M',
    '-x264-params', 'nal-hrd=cbr:force-cfr=1', '-movflags', '+faststart',
    file,
  ])
  return file
}
