// The real cut and still frame, on small generated videos.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import ffmpegStatic from 'ffmpeg-static';
import * as fingerprint from '../src/scoring/fingerprint.ts';
import { analyzeClip, fakeModels } from '../src/scoring/index.ts';
import { keyframeAt, still, trim } from '../src/clips/video.ts';
import { createHarness } from './helpers/app.ts';

const ffmpegPath = ffmpegStatic as unknown as string;
let dir;
const file = (name) => path.join(dir, name);
const make = (...args) => execFileSync(ffmpegPath, ['-v', 'error', '-y', ...args]);
// Moving colour blobs, with a keyframe every two seconds.
const scene = (name, seconds, size = '640x360') => make(
  '-f', 'lavfi', '-i', `gradients=s=${size}:d=${seconds}:r=25:n=6:seed=7:speed=0.05`, '-f', 'lavfi', '-i', `sine=d=${seconds}`,
  '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '50', '-keyint_min', '50', '-sc_threshold', '0', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file(name),
);
const lengthOf = async (path_, stream) => Number(JSON.parse(execFileSync(
  (await import('ffprobe-static')).default.path, ['-v', 'error', '-select_streams', stream, '-show_entries', 'stream=duration', '-of', 'json', path_],
).toString()).streams[0].duration);
const cut = async (name, start, end, out) => trim(file(name), { start, end }, await fingerprint.probe(file(name)), file(out));

test.before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'clipchain-test-'));
  scene('clip.mov', 8);
});
test.after(() => fs.rm(dir, { recursive: true, force: true }));

test('keyframes are found where they are', async () => {
  assert.equal(await keyframeAt(file('clip.mov'), 0), 0);
  assert.ok(Math.abs(await keyframeAt(file('clip.mov'), 4) - 4) < 0.05);
  assert.equal(await keyframeAt(file('clip.mov'), 3), null);
});

test('a cut on a keyframe is copied, not converted', async () => {
  const out = await cut('clip.mov', 2, 6, 'copied');
  assert.equal(path.extname(out), '.mov', 'a copy keeps its container');
  const info = await fingerprint.probe(out);
  assert.ok(Math.abs(info.durationSeconds - 4) < 0.3, `${info.durationSeconds}`);
  // The stored file is all that is kept, so the sound must be cut too.
  assert.ok(await lengthOf(out, 'a') < 4.3 && await lengthOf(out, 'v') < 4.3);
  // The same pick from the same file is the same bytes, so a resend is caught.
  assert.equal(await fingerprint.sha256File(out), await fingerprint.sha256File(await cut('clip.mov', 2, 6, 'again')));
});

test('a cut between keyframes is converted, and starts where it was asked to', async () => {
  const out = await cut('clip.mov', 3, 5.5, 'converted');
  assert.equal(path.extname(out), '.mp4');
  const info = await fingerprint.probe(out);
  assert.ok(Math.abs(info.durationSeconds - 2.5) < 0.2, `${info.durationSeconds}`);
  assert.equal(await fingerprint.sha256File(out), await fingerprint.sha256File(await cut('clip.mov', 3, 5.5, 'converted-again')));
  // It matches the pictures from second 3, not those of the keyframe before.
  make('-i', file('clip.mov'), '-ss', '3', '-t', '2.5', file('expected.mp4'));
  const score = fingerprint.similarity(await fingerprint.frameHashes(out), await fingerprint.frameHashes(file('expected.mp4')));
  assert.ok(score >= fingerprint.NEAR_DUPLICATE_THRESHOLD, `${score}`);
});

test('a webm pick is cut too', async () => {
  make('-i', file('clip.mov'), '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', file('clip.webm'));
  const out = await cut('clip.webm', 1.3, 4.3, 'from-webm');
  assert.ok(Math.abs((await fingerprint.probe(out)).durationSeconds - 3) < 0.3);
});

test('a still is a JPEG about 720 pixels on the long side', async () => {
  scene('big.mp4', 2, '1920x1080');
  make('-display_rotation', '90', '-i', file('big.mp4'), '-c', 'copy', file('portrait.mp4'));
  for (const [name, width, height] of [['big.mp4', 720, 404], ['portrait.mp4', 404, 720], ['clip.mov', 640, 360]] as const) {
    await still(file(name), file(`${name}.jpg`), 2);
    const bytes = await fs.readFile(file(`${name}.jpg`));
    assert.deepEqual([bytes[0], bytes[1]], [0xff, 0xd8], name);
    const info = JSON.parse(execFileSync((await import('ffprobe-static')).default.path, ['-v', 'error', '-show_streams', '-of', 'json', file(`${name}.jpg`)]).toString()).streams[0];
    assert.ok(Math.abs(info.width - width) <= 2 && Math.abs(info.height - height) <= 2, `${name}: ${info.width}x${info.height}`);
  }
  // A stated length longer than the pictures still gives a frame.
  await still(file('clip.mov'), file('late.jpg'), 500);
  assert.ok((await fs.stat(file('late.jpg'))).size > 0);
});

test('a crafted playlist is not opened by the cut', async () => {
  await fs.writeFile(file('playlist.mp4'), `#EXTM3U\n#EXTINF:8,\n${file('clip.mov')}\n#EXT-X-ENDLIST\n`);
  await assert.rejects(trim(file('playlist.mp4'), { start: 1, end: 2 }, { width: 640, height: 360 }, file('nope')), { code: 'not_a_video' });
});

test('a real video goes up in pieces, is trimmed, scored by the fake and shown', async (t) => {
  scene('long.mp4', 70, '320x180');
  const bytes = await fs.readFile(file('long.mp4'));
  const h = await createHarness({
    testUserHeader: true,
    video: null, // the real one
    analyzer: { ...fingerprint, analyzeClip: (job) => analyzeClip(job, fakeModels(0)) },
    tweak: (config) => { config.limits.maxClipBytes = 50e6; config.uploads.partBytes = Math.ceil(bytes.length / 3); },
  });
  t.after(() => h.close());
  const id = await h.uploadInParts(bytes, 'ana');
  await h.score(id, 'ana', { trimStart: 61, trimEnd: 68 }).expect(202);
  await h.services().pipeline.idle();
  const clip = await h.view(id, 'ana');
  assert.ok(['scored', 'needs_review'].includes(clip.status), `${clip.status}: ${clip.message}`);
  assert.deepEqual(clip.trim, { start: 61, end: 68 });
  assert.ok(Math.abs(clip.durationSeconds - 7) < 0.2);
  assert.notEqual(clip.sha256, await fingerprint.sha256File(file('long.mp4')));
  // What is stored is the seven seconds, not the seventy.
  const { rows: [{ storage_key: key }] } = await h.db.query('SELECT storage_key FROM clips WHERE id = $1', [id]);
  const kept = path.join(h.config.localObjectsDir, key);
  assert.deepEqual(await fs.readdir(path.join(h.config.localObjectsDir, 'clips')), [path.basename(key)]);
  assert.equal(await fingerprint.sha256File(kept), clip.sha256);
  assert.ok((await fingerprint.probe(kept)).durationSeconds < 7.3);
  assert.equal(clip.receipt.models[0].model, 'fake-analyzer');
  const image = await h.api().get(h.local(clip.stillUrl)).set('X-Test-User', 'ana').buffer(true)
    .parse((res, done) => { const all = []; res.on('data', (d) => all.push(d)); res.on('end', () => done(null, Buffer.concat(all))); })
    .expect(200);
  assert.deepEqual([image.body[0], image.body[1]], [0xff, 0xd8]);
  assert.deepEqual(await fs.readdir(h.config.tmpDir), []);
});
