#!/usr/bin/env node
// Scores the test clips with the real scoring module and caches every answer.
//   node eval/run.js [--limit n] [--ids c01,c02] [--repeat n] [--max-minutes 60]
//                    [--retry-errors] [--fresh]
// Only missing runs are made, so it can be stopped and started again.
// This uses paid API quota: --max-minutes counts all video ever sent to
// TwelveLabs from this folder, not only this run.
const fs = require('fs');
const config = require('../backend/src/config.ts').default;
const { analyzeClip } = require('../backend/src/scoring/index.ts');
const { sha256File, probe } = require('../backend/src/scoring/fingerprint');
const { PATHS, readManifest, clipPath, selectRows, positive, flags, main } = require('./lib/common');
const { scoringFingerprint, readRun, writeRun, addUsage, usedSeconds, oldFormula, failedModels } = require('./lib/runs');

const CONCURRENCY = 2;

main(async () => {
  const opts = flags({
    limit: { type: 'string' }, ids: { type: 'string' }, repeat: { type: 'string' }, 'max-minutes': { type: 'string' },
    'retry-errors': { type: 'boolean' }, fresh: { type: 'boolean' },
  });
  const rows = selectRows(readManifest(), { ids: opts.ids, limit: positive('limit', opts.limit) });
  const repeat = positive('repeat', opts.repeat) ?? 1;
  const maxSeconds = (positive('max-minutes', opts['max-minutes'], { integer: false }) ?? 60) * 60;
  const version = scoringFingerprint(config);
  fs.mkdirSync(PATHS.runs, { recursive: true });

  const missing = rows.filter((r) => !fs.existsSync(clipPath(r.id)));
  if (missing.length) throw new Error(`clips missing: ${missing.map((r) => r.id).join(', ')}. Run node eval/fetch.js first.`);

  const jobs = [];
  const outdated = [];
  // All first runs come before any repeat, so a stop at the limit still leaves
  // the widest possible coverage.
  for (let run = 1; run <= repeat; run++) {
    for (const row of rows) {
      const cached = opts.fresh ? null : readRun(row.id, run);
      const hash = await sha256File(clipPath(row.id));
      if (cached && (cached.scoringFingerprint !== version || cached.clipSha256 !== hash)) outdated.push(`${row.id} run ${run}`);
      else if (!cached || (opts['retry-errors'] && failedModels(cached).length)) jobs.push({ row, run, hash });
    }
  }
  if (outdated.length) {
    throw new Error(`${outdated.length} cached results come from other scoring code, models or clips (${outdated.slice(0, 3).join(', ')}...). Use --fresh to score again.`);
  }

  let used = usedSeconds();
  console.log(`${jobs.length} runs to do, ${rows.length * repeat - jobs.length} cached. ${(used / 60).toFixed(1)} of ${maxSeconds / 60} minutes used. Scoring code ${version}.`);

  // The scoring module retries failed calls by itself and logs each retry. The
  // service may count those too, so each one is charged as another full clip.
  // Two clips run at once and the log does not say which, hence the longer one.
  const active = new Set();
  const warn = console.warn;
  console.warn = (...args) => {
    warn(...args);
    if (String(args[0]).startsWith('[scoring] twelvelabs:') && active.size) {
      const seconds = Math.max(...active);
      used += seconds;
      addUsage({ id: 'retry', seconds });
    }
  };

  let stopped = false;
  const worker = async () => {
    while (jobs.length && !stopped) {
      const { row, run, hash } = jobs.shift();
      const { durationSeconds } = await probe(clipPath(row.id));
      if (used + durationSeconds > maxSeconds) { stopped = true; jobs.unshift({ row, run, hash }); return; }
      used += durationSeconds;
      addUsage({ id: row.id, run, seconds: durationSeconds });
      active.add(durationSeconds);
      const stages = {};
      const startedAt = Date.now();
      try {
        const result = await analyzeClip({ filePath: clipPath(row.id), declaredCategory: row.category, onStage: (stage, state) => { stages[stage] = state; } });
        const record = {
          id: row.id, run, at: new Date(startedAt).toISOString(), seconds: Math.round((Date.now() - startedAt) / 100) / 10,
          clipSha256: hash, clipSeconds: durationSeconds, scoringFingerprint: version, stages, ...result, oldFormulaScore: oldFormula(result.receipt),
        };
        writeRun(record);
        const failed = failedModels(record);
        console.log(`${row.id} run ${run}: ${record.outcome}, new ${record.scoreX10 === null ? 'none' : (record.scoreX10 / 10).toFixed(1)}, old ${record.oldFormulaScore ?? 'none'}, ${record.seconds} s${failed.length ? `, NO ANSWER FROM ${failed.join(' and ')}` : ''}`);
      } finally {
        active.delete(durationSeconds);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  console.log(`${(used / 60).toFixed(1)} of ${maxSeconds / 60} TwelveLabs minutes used so far.`);
  if (jobs.length) throw new Error(`stopped at the --max-minutes limit with ${jobs.length} runs left`);
});
