#!/usr/bin/env node
// Downloads every source in manifest.csv and cuts the test clips.
//   node eval/fetch.js [--ids c01,c02] [--limit n] [--force] [--update-hashes]
// Safe to stop and run again: finished clips are skipped.
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');
const { setTimeout: sleep } = require('timers/promises');
const { sha256File, probe } = require('../backend/src/scoring/fingerprint.ts');
const { ffmpeg, ENCODE, CLEAN } = require('./lib/media');
const { PATHS, readManifest, writeManifest, clipPath, selectRows, positive, flags, main } = require('./lib/common');

const USER_AGENT = 'clipchain-eval/1.0 (automated research downloader)';
const PAUSE_MS = 3_000;
const MAX_CLIPS_BYTES = 600e6;

async function download(url, file) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(900_000) });
    if (response.ok) {
      await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(`${file}.part`));
      return fs.renameSync(`${file}.part`, file);
    }
    await response.body?.cancel();
    if (attempt >= 5 || ![429, 500, 502, 503, 504].includes(response.status)) throw new Error(`HTTP ${response.status} for ${url}`);
    const wait = Math.max(Number(response.headers.get('retry-after')) || 0, 10 * attempt);
    console.log(`  HTTP ${response.status}, waiting ${wait} s`);
    await sleep(wait * 1000);
  }
}

async function cut(source, row, target) {
  const side = `${target}.part.mp4`;
  await ffmpeg([
    '-ss', row.start_seconds, '-i', source, '-t', row.duration_seconds, ...CLEAN,
    // At most 720 lines on the short side, never enlarged, even sizes for H.264.
    '-vf', "scale='if(gt(iw,ih),-2,min(720,trunc(iw/2)*2))':'if(gt(iw,ih),min(720,trunc(ih/2)*2),-2)',setsar=1",
    // "drop" is for sources with music or effects added later, which may not be
    // free to reuse and are not what a camera recorded.
    '-r', '30', ...ENCODE, ...(row.audio === 'drop' ? ['-an'] : []), '-crf', '25', '-maxrate', '4M', '-bufsize', '8M', side,
  ]);
  const { durationSeconds } = await probe(side);
  if (Math.abs(durationSeconds - Number(row.duration_seconds)) > 1) {
    fs.rmSync(side);
    throw new Error(`the cut is ${durationSeconds} s long, the manifest says ${row.duration_seconds} s`);
  }
  fs.renameSync(side, target);
}

main(async () => {
  const opts = flags({ ids: { type: 'string' }, limit: { type: 'string' }, force: { type: 'boolean' }, 'update-hashes': { type: 'boolean' } });
  const manifest = readManifest();
  const rows = selectRows(manifest, { ids: opts.ids, limit: positive('limit', opts.limit) });
  const work = path.join(PATHS.cache, 'sources');
  fs.mkdirSync(PATHS.clips, { recursive: true });
  fs.mkdirSync(work, { recursive: true });
  const failures = [];
  const changed = [];

  for (const row of rows) {
    const target = clipPath(row.id);
    if (!opts.force && fs.existsSync(target) && (!row.sha256 || (await sha256File(target)) === row.sha256)) {
      if (!row.sha256) { row.sha256 = await sha256File(target); writeManifest(manifest); }
      continue;
    }
    const source = path.join(work, row.id);
    console.log(row.id);
    try {
      if (!fs.existsSync(source)) {
        await download(row.file_url, source);
        await sleep(PAUSE_MS);
      }
      await cut(source, row, target);
      const hash = await sha256File(target);
      if (row.sha256 && row.sha256 !== hash && !opts['update-hashes']) changed.push(row.id);
      else { row.sha256 = hash; writeManifest(manifest); }
    } catch (err) {
      failures.push(row.id);
      console.error(`${row.id} failed: ${err.message}`);
    } finally {
      fs.rmSync(source, { force: true });
    }
  }

  const bytes = fs.readdirSync(PATHS.clips).reduce((sum, f) => sum + fs.statSync(path.join(PATHS.clips, f)).size, 0);
  console.log(`${rows.length - failures.length} of ${rows.length} clips ready, ${(bytes / 1e6).toFixed(0)} MB in eval/clips`);
  if (bytes > MAX_CLIPS_BYTES) throw new Error('eval/clips is over 600 MB');
  if (changed.length) console.log(`These clips differ from the manifest hash, usually because of another ffmpeg build: ${changed.join(', ')}. Use --update-hashes --force to accept them.`);
  if (failures.length) throw new Error(`failed: ${failures.join(', ')}. Run again to retry.`);
});
