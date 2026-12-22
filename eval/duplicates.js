#!/usr/bin/env node
// Measures duplicate detection: altered copies of 10 clips must be caught, and
// different clips must not match. Runs locally, no API calls.
//   node eval/duplicates.js [--ids c01,c02]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { sha256File, frameHashes, similarity, NEAR_DUPLICATE_THRESHOLD } = require('../backend/src/scoring/fingerprint.ts');
const { ffmpeg, ENCODE, CLEAN } = require('./lib/media');
const { writeFileSafely } = require('./lib/csv');
const { PATHS, readManifest, clipPath, selectRows, flags, main } = require('./lib/common');

const video = (filter) => ['-vf', filter, ...ENCODE, '-crf', '25'];
const ALTERATIONS = {
  'lower bitrate': () => [...ENCODE, '-b:v', '300k', '-maxrate', '300k', '-bufsize', '600k'],
  'rescaled to 360 lines': () => video("scale='if(gt(iw,ih),-2,360)':'if(gt(iw,ih),360,-2)'"),
  'cropped 5 percent': () => video('crop=trunc(iw*0.95/2)*2:trunc(ih*0.95/2)*2'),
  'first second trimmed': () => ['-ss', '1', ...ENCODE, '-crf', '25'],
  letterboxed: () => video('pad=iw:trunc(ih*1.25/2)*2:0:(oh-ih)/2:black'),
  brighter: () => video('eq=brightness=0.12'),
};

main(async () => {
  const opts = flags({ ids: { type: 'string' } });
  const rows = readManifest().filter((r) => fs.existsSync(clipPath(r.id)));
  // Ids were assigned at random, so the first 10 are a random 10.
  const chosen = opts.ids ? selectRows(rows, { ids: opts.ids }) : rows.slice(0, 10);
  if (!chosen.length) throw new Error('no clips. Run node eval/fetch.js first.');

  const prints = new Map();
  for (const { id } of rows) prints.set(id, { hash: await sha256File(clipPath(id)), frames: await frameHashes(clipPath(id)) });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipchain-dup-'));
  const copies = [];
  try {
    for (const { id } of chosen) {
      for (const [change, args] of Object.entries(ALTERATIONS)) {
        const file = path.join(dir, 'copy.mp4');
        await ffmpeg(['-i', clipPath(id), ...CLEAN, ...args(), file]);
        const exact = (await sha256File(file)) === prints.get(id).hash;
        const frames = await frameHashes(file);
        const own = similarity(frames, prints.get(id).frames);
        const others = rows.filter((r) => r.id !== id).map((r) => ({ id: r.id, similarity: similarity(frames, prints.get(r.id).frames) }));
        copies.push({
          id, change, exact, similarity: own, caught: exact || own >= NEAR_DUPLICATE_THRESHOLD,
          wrongMatches: others.filter((o) => o.similarity >= NEAR_DUPLICATE_THRESHOLD),
        });
      }
      console.log(`${id}: ${copies.filter((c) => c.id === id && c.caught).length} of ${Object.keys(ALTERATIONS).length} copies caught`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const pairs = [];
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      pairs.push({ a: rows[i].id, b: rows[j].id, similarity: similarity(prints.get(rows[i].id).frames, prints.get(rows[j].id).frames) });
    }
  }
  pairs.sort((x, y) => y.similarity - x.similarity);

  const caughtAll = chosen.filter(({ id }) => copies.filter((c) => c.id === id).every((c) => c.caught)).length;
  const result = {
    measuredAt: new Date().toISOString(),
    threshold: NEAR_DUPLICATE_THRESHOLD,
    clipsAltered: chosen.length,
    clipsFullyCaught: caughtAll, // every altered copy of the clip was caught
    copiesMade: copies.length,
    copiesCaught: copies.filter((c) => c.caught).length,
    byChange: Object.keys(ALTERATIONS).map((change) => {
      const of = copies.filter((c) => c.change === change);
      return { change, made: of.length, caught: of.filter((c) => c.caught).length, lowestSimilarity: Math.min(...of.map((c) => c.similarity)) };
    }),
    missed: copies.filter((c) => !c.caught).map(({ id, change, similarity: s }) => ({ id, change, similarity: s })),
    differentClips: rows.length,
    differentPairs: pairs.length,
    falseMatches: pairs.filter((p) => p.similarity >= NEAR_DUPLICATE_THRESHOLD),
    copiesMatchingAnotherClip: copies.filter((c) => c.wrongMatches.length).map(({ id, change, wrongMatches }) => ({ id, change, wrongMatches })),
    closestDifferentPairs: pairs.slice(0, 5),
  };
  writeFileSafely(PATHS.duplicates, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`${caughtAll} of ${chosen.length} clips caught in every version (${result.copiesCaught} of ${copies.length} copies). ${result.falseMatches.length} false matches in ${pairs.length} pairs of different clips. Closest different pair: ${pairs[0] ? pairs[0].similarity.toFixed(3) : 'none'}, limit ${NEAR_DUPLICATE_THRESHOLD}.`);
});
