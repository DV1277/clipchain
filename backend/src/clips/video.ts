// Cuts the part of an upload that gets scored, and takes its still frame. The
// input is a stranger's file, so every ffmpeg call goes through scoring/media.ts.
import fs from 'fs';
import path from 'path';
import { ffmpeg, ffprobe, inputArgs, threads } from '../scoring/media.ts';
import { probe } from '../scoring/fingerprint.ts';
import { proxySize } from '../scoring/proxy.ts';

const KEYFRAME_TOLERANCE = 0.05; // seconds
const LENGTH_TOLERANCE = 0.3;
const STILL_LONG_SIDE = 720;

const seconds = (n) => n.toFixed(3);

function notAVideo(reason) {
  return Object.assign(new Error(`This file could not be read as a video: ${reason}`), { code: 'not_a_video' });
}

// The time of the keyframe at `at` (within the tolerance), measured from the
// start of the file as ffmpeg's -ss is, or null when there is none.
async function keyframeAt(filePath, at) {
  if (at <= KEYFRAME_TOLERANCE) return 0;
  try {
    const info = JSON.parse(await ffprobe(
      ['-select_streams', 'V:0', '-show_entries', 'format=start_time:packet=pts_time,flags', '-of', 'json', ...inputArgs(filePath)],
      { timeoutMs: 30_000 },
    ));
    const offset = Number(info.format?.start_time) || 0;
    for (const packet of info.packets || []) {
      const time = Number(packet.pts_time) - offset;
      if (String(packet.flags).startsWith('K') && Math.abs(time - at) <= KEYFRAME_TOLERANCE) return time;
    }
  } catch { /* too many packets to list, say: converting still works */ }
  return null;
}

// Copies the pictures without touching them. Returns false when the result is
// not the wanted length, so the caller converts instead.
async function copyPart(input, output, from, length) {
  try {
    await ffmpeg([
      '-ss', seconds(from), ...inputArgs(input), '-t', seconds(length),
      '-map', '0:V:0', '-map', '0:a:0?', '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact',
      '-c', 'copy', '-avoid_negative_ts', 'make_zero', '-y', output,
    ], { timeoutMs: 60_000, first: true });
    return Math.abs((await probe(output)).durationSeconds - length) <= LENGTH_TOLERANCE;
  } catch (err) {
    if (err.interrupted) throw err;
    return false;
  }
}

// Converts at the size the models are shown anyway (see scoring/proxy.ts), so a
// trimmed 4K clip costs little memory and is not converted a second time.
async function convertPart(input, output, info, from, length) {
  const size = proxySize(info.width, info.height);
  try {
    await ffmpeg([
      ...threads, '-ss', seconds(from), ...inputArgs(input), '-t', seconds(length),
      '-map', '0:V:0', '-map', '0:a:0?', '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact',
      '-vf', `scale=${size.width}:${size.height},pad=${size.canvasWidth}:${size.canvasHeight}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p`,
      '-fpsmax', '30',
      '-c:v', 'libx264', ...threads, '-preset', 'veryfast', '-crf', '26', '-maxrate', '1500k', '-bufsize', '3000k',
      '-c:a', 'aac', '-b:a', '64k', '-ac', '1', '-ar', '44100',
      '-movflags', '+faststart', '-y', output,
    ], { timeoutMs: 6 * 60_000, first: true });
  } catch (err) {
    if (err.interrupted) throw err;
    throw notAVideo(err.message);
  }
}

// Writes the seconds from `start` to `end` of the input to a new file and
// returns its path. `info` is the probe of the input. A straight copy is exact
// only when the cut starts on a keyframe; anything else is converted.
async function trim(input, { start, end }, info, outputBase) {
  const length = end - start;
  const keyframe = await keyframeAt(input, start);
  if (keyframe !== null) {
    const copied = `${outputBase}${path.extname(input)}`;
    // A hair past the keyframe, so rounding cannot land on the one before.
    if (await copyPart(input, copied, keyframe ? keyframe + 0.001 : 0, length)) return copied;
    await fs.promises.rm(copied, { force: true });
  }
  const converted = `${outputBase}.mp4`;
  await convertPart(input, converted, info, start, length);
  return converted;
}

// One JPEG from the middle of the clip, at most 720 pixels on the long side.
async function still(input, output, durationSeconds) {
  const side = STILL_LONG_SIDE;
  const grab = (at) => ffmpeg([
    ...threads, '-ss', seconds(at), ...inputArgs(input),
    '-map', '0:V:0', '-frames:v', '1',
    '-vf', `scale=w='iw*if(gt(sar,0),sar,1)':h=ih,scale=w='min(${side},iw)':h='min(${side},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1`,
    '-q:v', '4', '-map_metadata', '-1', '-f', 'image2', '-update', '1', '-y', output,
  ], { timeoutMs: 60_000, first: true });
  await grab(Math.max(0, durationSeconds / 2)).catch(() => {});
  // Some files state a length their pictures do not reach.
  if (!(await fs.promises.stat(output).catch(() => null))?.size) await grab(0);
  if (!(await fs.promises.stat(output).catch(() => null))?.size) throw notAVideo('no still frame could be taken');
}

export { trim, still, keyframeAt };
