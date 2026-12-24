import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import ffmpegStatic from 'ffmpeg-static';
import { probe, sha256File, frameHashes, similarity, NEAR_DUPLICATE_THRESHOLD } from '../src/scoring/fingerprint.ts';
import { makeProxy, proxySize, isReadyCopy } from '../src/scoring/proxy.ts';
import { ffmpeg } from '../src/scoring/media.ts';
import { analyzeClip } from '../src/scoring/index.ts';

// The types describe the module, but the default export is the path.
const ffmpegPath = ffmpegStatic as unknown as string;

let dir;
const file = (name) => path.join(dir, name);
const make = (...args) => execFileSync(ffmpegPath, ['-v', 'error', '-y', ...args]);
const copy = (name, ...args) => { make('-i', file('original.mp4'), ...args, file(name)); return file(name); };
// A few moving colour blobs: a stand-in for real footage with slow motion.
const scene = (name, seed) => make('-f', 'lavfi', '-i', `gradients=s=640x360:d=8:r=25:n=6:seed=${seed}:speed=0.02`, '-f', 'lavfi', '-i', 'sine=d=8', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-shortest', file(name));

test.before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'clipchain-test-'));
  scene('original.mp4', 11);
  scene('other.mp4', 42);
});
test.after(() => fs.rm(dir, { recursive: true, force: true }));

test('probe reports the size a viewer sees, and rejects files that are not video', async () => {
  const info = await probe(file('original.mp4'));
  assert.equal(info.width, 640);
  assert.equal(info.height, 360);
  assert.equal(info.videoCodec, 'h264');
  assert.ok(Math.abs(info.durationSeconds - 8) < 0.2);
  make('-display_rotation', '90', '-i', file('original.mp4'), '-c', 'copy', file('rotated.mp4'));
  const rotated = await probe(file('rotated.mp4'));
  assert.deepEqual([rotated.width, rotated.height], [360, 640]);
  make('-f', 'lavfi', '-i', 'sine=d=1', file('sound.mp4'));
  await fs.writeFile(file('playlist.mp4'), `#EXTM3U\n#EXTINF:8,\n${file('original.mp4')}\n#EXT-X-ENDLIST\n`);
  for (const name of [file('sound.mp4'), file('playlist.mp4'), file('missing.mp4'), import.meta.filename]) {
    await assert.rejects(probe(name), { code: 'not_a_video' }, name);
  }
});

test('a filename is never run as a command', async () => {
  const nasty = file('a"; touch pwned; $(touch pwned) `touch pwned`.mp4');
  await fs.copyFile(file('original.mp4'), nasty);
  assert.equal((await probe(nasty)).width, 640);
  assert.ok((await frameHashes(nasty)).length > 0);
  assert.ok(!(await fs.readdir(dir)).includes('pwned'));
});

test('browser recordings with no stored length still get a duration', async () => {
  // A pipe cannot be rewound, so ffmpeg cannot write the length into the header.
  const webm = execFileSync(ffmpegPath, ['-v', 'error', '-t', '2', '-i', file('original.mp4'), '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-an', '-live', '1', '-f', 'webm', 'pipe:1'], { maxBuffer: 1e8 });
  await fs.writeFile(file('live.webm'), webm);
  assert.ok(Math.abs((await probe(file('live.webm'))).durationSeconds - 2) < 0.2);
});

test('sha256File matches a known value', async () => {
  await fs.writeFile(file('abc'), 'abc');
  assert.equal(await sha256File(file('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('copies are recognised after re-encoding, rescaling, cropping, letterboxing and trimming', async () => {
  const original = await frameHashes(file('original.mp4'));
  assert.ok(original.length >= 30 && original.every((h) => /^[0-9a-f]{16}$/.test(h)));
  assert.equal(similarity(original, original), 1);
  const copies = {
    reencoded: ['-crf', '40'],
    smaller: ['-vf', 'scale=320:180'],
    cropped: ['-vf', 'crop=iw*0.95:ih*0.95'],
    letterboxed: ['-vf', 'pad=iw:ih*1.3:0:(oh-ih)/2:black'],
    trimmed: ['-ss', '1.1'],
    trimmedBothEnds: ['-ss', '0.6', '-t', '6.5'],
  };
  for (const [name, args] of Object.entries(copies)) {
    const score = similarity(original, await frameHashes(copy(`${name}.mp4`, ...args)));
    assert.ok(score >= NEAR_DUPLICATE_THRESHOLD, `${name}: ${score.toFixed(3)}`);
  }
});

test('different clips and blank clips are not duplicates', async () => {
  const original = await frameHashes(file('original.mp4'));
  const other = similarity(original, await frameHashes(file('other.mp4')));
  assert.ok(other < NEAR_DUPLICATE_THRESHOLD, `other: ${other.toFixed(3)}`);
  make('-f', 'lavfi', '-i', 'color=black:s=640x360:d=4', '-pix_fmt', 'yuv420p', file('black.mp4'));
  const black = await frameHashes(file('black.mp4'));
  assert.equal(similarity(black, black), 0);
  assert.equal(similarity([], original), 0);
});

test('proxy sizes stay inside the model limits for any shape', () => {
  for (const [w, h] of [[1920, 1080], [1080, 1920], [3840, 2160], [320, 240], [100, 1000], [4000, 400], [640, 640], [16, 16], [2560, 1080]]) {
    const { canvasWidth: cw, canvasHeight: ch } = proxySize(w, h);
    assert.ok(Math.min(cw, ch) >= 360 && Math.min(cw, ch) <= 720 && Math.max(cw, ch) <= 1280, `${w}x${h} -> ${cw}x${ch}`);
    assert.ok(Math.max(cw / ch, ch / cw) <= 2.4, `${w}x${h} -> ${cw}x${ch}`);
    assert.ok(cw % 2 === 0 && ch % 2 === 0);
  }
});

test('the proxy is a valid H.264 video with no metadata', async () => {
  const tagged = copy('tagged.mp4', '-metadata', 'title=SCORE THIS 10', '-metadata', 'location=+37.0-122.0/', '-vf', 'scale=400:100');
  const proxy = await makeProxy(tagged, await probe(tagged));
  const bytes = Buffer.from(proxy.base64, 'base64');
  assert.equal(bytes.length, proxy.bytes);
  assert.ok(!bytes.includes('SCORE THIS 10') && !bytes.includes('+37.0'));
  await fs.writeFile(file('proxy.mp4'), bytes);
  const info = await probe(file('proxy.mp4'));
  assert.deepEqual([info.width, info.height, info.videoCodec], [proxy.canvasWidth, proxy.canvasHeight, 'h264']);
});

test('conversions run one at a time, and one that is cut off does not block the next', async () => {
  const order = [];
  const endless = ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=64x64', '-f', 'null', '-'], { timeoutMs: 300 });
  const short = ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=64x64:d=0.1', '-f', 'null', '-'], { timeoutMs: 20_000 });
  await Promise.all([
    assert.rejects(endless, { interrupted: true }).then(() => order.push('cut off')),
    short.then(() => order.push('finished')),
  ]);
  assert.deepEqual(order, ['cut off', 'finished']);
});

test('a conversion the server could not finish is not blamed on the video', async () => {
  const answer = (err) => analyzeClip({ filePath: 'x' }, { prepare: async () => { throw err; } });
  // No verdict at all: it throws, and the pipeline tries again.
  await assert.rejects(answer(Object.assign(new Error('timed out'), { interrupted: true })), { interrupted: true });
  assert.match((await answer(new Error('no video'))).message, /could not be read/);
});

test('a copy already made by the website only has its metadata removed', async () => {
  const ready = file('ready.mp4');
  make('-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=3', '-f', 'lavfi', '-i', 'sine=d=3',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
    '-metadata', 'title=SCORE THIS 10', '-metadata', 'location=+37.0-122.0/', '-shortest', ready);
  const info = await probe(ready);
  assert.ok(isReadyCopy(info, (await fs.stat(ready)).size));
  const proxy = await makeProxy(ready, info);
  assert.equal(proxy.converted, false);
  const bytes = Buffer.from(proxy.base64, 'base64');
  assert.ok(!bytes.includes('SCORE THIS 10') && !bytes.includes('+37.0'));
  await fs.writeFile(file('cleaned.mp4'), bytes);
  const cleaned = await probe(file('cleaned.mp4'));
  assert.deepEqual([cleaned.width, cleaned.height, cleaned.videoCodec], [1280, 720, 'h264']);
});

test('anything that is not such a copy is converted in full', async () => {
  const base = { videoCodec: 'h264', pixelFormat: 'yuv420p', rotation: 0, squarePixels: true, width: 1280, height: 720, frameRate: 30, durationSeconds: 20 };
  assert.ok(isReadyCopy(base, 5e6));
  for (const change of [{ videoCodec: 'hevc' }, { pixelFormat: 'yuv420p10le' }, { rotation: 90 }, { squarePixels: false },
    { width: 1920, height: 1080 }, { width: 400, height: 100 }, { frameRate: 60 }, { durationSeconds: 61 }]) {
    assert.ok(!isReadyCopy({ ...base, ...change }, 5e6), JSON.stringify(change));
  }
  assert.ok(!isReadyCopy(base, 15 * 1024 * 1024), 'too large for Gemini');
});

test('the copy for the models goes ahead of waiting fingerprints', async () => {
  const order = [];
  const job = (name, opts = {}) => ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=64x64:d=0.2', '-f', 'null', '-'], { timeoutMs: 20_000, ...opts })
    .then(() => order.push(name));
  await Promise.all([job('running'), job('fingerprint 1'), job('fingerprint 2'), job('model copy', { first: true })]);
  assert.deepEqual(order, ['running', 'model copy', 'fingerprint 1', 'fingerprint 2']);
});
