import crypto from 'crypto';
import fs from 'fs';
import { pipeline } from 'stream/promises';
import { ffmpeg, ffprobe, inputArgs, threads } from './media.ts';

const FRAMES_PER_SECOND = 4; // a trimmed copy is never more than 1/8 s out of step
const MAX_FRAMES = 260; // 65 s, just over the 60 s clip limit
const GRID = 96; // each frame is read as a 96x96 grayscale picture
const MIN_STEP = 2; // smaller brightness changes are compression noise in flat areas
const FLAT_HASH = '0000000000000000'; // marks a frame with no visible detail

// Measured on 23 real clips (NASA, public-domain Wikimedia, and local footage),
// each altered in 11 ways, plus 3,795 pairs of unrelated clips:
//   unrelated clips:          median 0.53, highest 0.760
//   re-encoded at low quality: median 0.97   smaller picture: median 0.98
//   cropped 6% / 10%:          median 0.94 / 0.89
//   letterboxed / pillarboxed: median 0.98 / 0.97
//   first 1.1 s / 2.3 s cut:   median 0.95 / 0.96
//   cut + crop + shrink:       median 0.91
// 0.80 looked safe on those clips. On the 60 clips in eval/ it was not: dark or
// plain scenes (night sky, open water, sunsets) matched each other. There, with
// 1,770 pairs of different clips and 420 altered copies:
//   limit 0.80: 9 false pairs, 5 copies missed
//   limit 0.85: 0 false pairs, 19 copies missed (mostly 10% crops)
//   limit 0.90: 0 false pairs, 80 copies missed
// Refusing an honest clip is worse than missing a heavy crop, so it is 0.85.
// It was chosen on these clips, so expect somewhat worse results on new ones.
// Mirrored copies (median 0.58) are not detected.
const NEAR_DUPLICATE_THRESHOLD = 0.85;

function notAVideo(reason) {
  return Object.assign(new Error(`This file could not be read as a video: ${reason}`), { code: 'not_a_video' });
}

// Generous: a busy half-CPU server takes many times longer than a laptop.
const PROBE_TIMEOUT_MS = 60_000;

// Throws `not_a_video` only when the file really cannot be read. Running out of
// time, or being killed by the host, throws as it came (`interrupted`), so the
// caller can try again instead of blaming the video.
async function probe(filePath, timeoutMs = PROBE_TIMEOUT_MS) {
  let info;
  try {
    info = JSON.parse(await ffprobe(
      ['-print_format', 'json', '-show_format', '-show_streams', ...inputArgs(filePath)],
      { timeoutMs },
    ));
  } catch (err) {
    if (err.interrupted) throw err;
    throw notAVideo(err.message);
  }
  // Cover art is stored as a one-picture video stream, so it must be skipped.
  const stream = (info.streams || []).find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!stream || !stream.width || !stream.height) throw notAVideo('it has no video track');

  let durationSeconds = Number(stream.duration) || Number(info.format?.duration) || 0;
  // Clips recorded in a browser are often webm files with no stored length.
  if (!durationSeconds) durationSeconds = await lastPacketTime(filePath, stream.index, timeoutMs);
  if (!(durationSeconds > 0)) throw notAVideo('it has no length');

  // Phones store portrait video as landscape plus a rotation flag. Report the
  // size a viewer sees, which is also what ffmpeg outputs.
  const rotation = Number(stream.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? stream.tags?.rotate ?? 0);
  const sideways = Math.abs(rotation) % 180 === 90;
  const [num, den] = String(stream.avg_frame_rate || '0/0').split('/').map(Number);
  return {
    durationSeconds: Math.round(durationSeconds * 1000) / 1000,
    width: sideways ? stream.height : stream.width,
    height: sideways ? stream.width : stream.height,
    videoCodec: stream.codec_name,
    pixelFormat: stream.pix_fmt,
    rotation,
    frameRate: den ? num / den : null,
    squarePixels: [undefined, '0:1', '1:1'].includes(stream.sample_aspect_ratio),
  };
}

async function lastPacketTime(filePath, streamIndex, timeoutMs) {
  try {
    const out = await ffprobe(
      ['-select_streams', String(streamIndex), '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', ...inputArgs(filePath)],
      { timeoutMs },
    );
    return out.split('\n').reduce((max, line) => Math.max(max, parseFloat(line) || 0), 0);
  } catch (err) {
    if (err.interrupted) throw err;
    return 0;
  }
}

async function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(filePath), hash);
  return hash.digest('hex');
}

// One 64-bit difference hash (dHash) per sampled frame, as 16 hex characters.
async function frameHashes(filePath) {
  let raw;
  try {
    raw = await ffmpeg(
      [...threads, ...inputArgs(filePath), '-map', '0:V:0', '-vf', `fps=${FRAMES_PER_SECOND},scale=${GRID}:${GRID}:flags=area,format=gray`,
        '-frames:v', String(MAX_FRAMES), '-f', 'rawvideo', 'pipe:1'],
      { timeoutMs: 4 * 60_000, encoding: 'buffer' },
    );
  } catch (err) {
    if (err.interrupted) throw err;
    throw notAVideo(err.message);
  }
  const size = GRID * GRID;
  const frames = [];
  for (let at = 0; at + size <= raw.length; at += size) frames.push(raw.subarray(at, at + size));
  const box = contentBox(frames);
  return frames.map((frame) => differenceHash(frame, box));
}

// Finds the picture inside letterbox or pillarbox bars. A bar is a row or
// column that stays one flat shade through the whole clip.
function contentBox(frames) {
  const isBar = (pixelAt) => {
    let min = 255;
    let max = 0;
    for (const frame of frames) {
      for (let i = 0; i < GRID; i++) {
        const v = frame[pixelAt(i)];
        if (v < min) min = v;
        if (v > max) max = v;
      }
      if (max - min > 12) return false;
    }
    return true;
  };
  const limit = Math.floor(GRID * 0.4); // always keep at least the middle fifth
  const barSize = (pixelAt) => {
    let n = 0;
    while (n < limit && isBar((i) => pixelAt(n, i))) n++;
    return n ? n + 1 : 0; // the next line is a blend of bar and picture
  };
  return {
    top: barSize((n, i) => n * GRID + i),
    bottom: GRID - barSize((n, i) => (GRID - 1 - n) * GRID + i),
    left: barSize((n, i) => i * GRID + n),
    right: GRID - barSize((n, i) => i * GRID + (GRID - 1 - n)),
  };
}

// Shrinks the picture to 9x8 average brightness values and records, for each
// neighbouring pair in a row, whether it gets darker to the right.
function differenceHash(frame, { top, bottom, left, right }) {
  const cell = new Float64Array(72);
  let min = 255;
  let max = 0;
  for (let row = 0; row < 8; row++) {
    const y0 = Math.floor(top + ((bottom - top) * row) / 8);
    const y1 = Math.max(y0 + 1, Math.floor(top + ((bottom - top) * (row + 1)) / 8));
    for (let col = 0; col < 9; col++) {
      const x0 = Math.floor(left + ((right - left) * col) / 9);
      const x1 = Math.max(x0 + 1, Math.floor(left + ((right - left) * (col + 1)) / 9));
      let sum = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += frame[y * GRID + x];
      const mean = sum / ((y1 - y0) * (x1 - x0));
      cell[row * 9 + col] = mean;
      if (mean < min) min = mean;
      if (mean > max) max = mean;
    }
  }
  // Black or blank frames would hash to compression noise.
  if (max - min < 4) return FLAT_HASH;
  let hex = '';
  for (let row = 0; row < 8; row++) {
    let byte = 0;
    for (let col = 0; col < 8; col++) byte = (byte << 1) | (cell[row * 9 + col] - cell[row * 9 + col + 1] > MIN_STEP ? 1 : 0);
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

function bitCount(n) {
  let v = n - ((n >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

// Slides the shorter clip along the longer one and returns the best average
// share of matching bits, 0..1. Comparing in time order is what separates a
// trimmed copy from two clips that merely share a similar-looking frame.
function similarity(a, b) {
  const parse = (hashes) => (hashes || []).map((h) => (h === FLAT_HASH ? null : [parseInt(h.slice(0, 8), 16), parseInt(h.slice(8), 16)]));
  const [short, long] = [parse(a), parse(b)].sort((x, y) => x.length - y.length);
  if (!short.length) return 0;
  // Both ends may have been trimmed differently, so a partial overlap counts,
  // but only if it covers most of the shorter clip and has enough real detail.
  const minOverlap = Math.max(1, Math.ceil(short.length * 0.7));
  // Three is enough because night clips (lightning, meteors) are mostly black.
  const minDetailed = Math.min(3, minOverlap);
  let best = 0;
  for (let shift = minOverlap - short.length; shift <= long.length - minOverlap; shift++) {
    let bits = 0;
    let compared = 0;
    let detailed = 0;
    for (let i = Math.max(0, -shift); i < short.length && i + shift < long.length; i++) {
      const x = short[i];
      const y = long[i + shift];
      if (!x && !y) continue; // two blank frames say nothing
      compared++;
      if (!x || !y) { bits += 32; continue; }
      detailed++;
      bits += bitCount(x[0] ^ y[0]) + bitCount(x[1] ^ y[1]);
    }
    if (detailed < minDetailed) continue;
    best = Math.max(best, 1 - bits / (compared * 64));
  }
  return best;
}

export { probe, sha256File, frameHashes, similarity, NEAR_DUPLICATE_THRESHOLD };
