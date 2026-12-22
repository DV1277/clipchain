import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { analyzeClip, fakeModels, fakeReading } from '../src/scoring/index.ts';

const hashOf = (n) => createHash('sha256').update(String(n)).digest('hex');

test('the fake gives the same answer for the same file, and every kind of ending', async () => {
  assert.deepEqual(fakeReading('gemini', hashOf(1)), fakeReading('gemini', hashOf(1)));
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'clipchain-test-'));
  const seen = { agreement: new Set(), outcome: new Set(), level: new Set() };
  try {
    for (let n = 0; n < 80; n++) {
      const file = path.join(dir, `${n}`);
      await fs.writeFile(file, String(n));
      const { error } = console;
      console.error = () => {}; // the missing judge is logged
      const result = await analyzeClip({ filePath: file }, fakeModels(0)).finally(() => { console.error = error; });
      seen.agreement.add(result.receipt.agreement);
      seen.outcome.add(result.outcome);
      for (const m of result.receipt.models) seen.level.add(m.frequencyClass);
      if (n === 0) assert.deepEqual(await analyzeClip({ filePath: file }, fakeModels(0)), result);
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
  assert.deepEqual([...seen.agreement].sort(), ['adjacent', 'conflict', 'exact', 'single']);
  assert.deepEqual([...seen.outcome].sort(), ['needs_review', 'scored']);
  assert.equal(seen.level.size, 5);
});

// config.ts is read once per process, so each case gets its own.
const loadConfig = (env) => new Promise<{ failed: boolean; output: string }>((resolve) => {
  execFile(process.execPath, ['-e', `import(${JSON.stringify(new URL('../src/config.ts', import.meta.url).href)}).then((m) => console.log(m.default.analyzer.kind))`],
    { env: { PATH: process.env.PATH, ...env } },
    (err, stdout, stderr) => resolve({ failed: Boolean(err), output: `${stdout}${stderr}` }));
});

test('the fake analyzer is refused in production', async () => {
  const production = await loadConfig({ NODE_ENV: 'production', ANALYZER: 'fake' });
  assert.ok(production.failed);
  assert.match(production.output, /refused when NODE_ENV=production/);
  assert.match((await loadConfig({ NODE_ENV: 'development', ANALYZER: 'fake' })).output, /^fake/);
  assert.match((await loadConfig({ NODE_ENV: 'production', ANALYZER: 'live' })).output, /^live/);
  assert.match((await loadConfig({ ANALYZER: 'pretend' })).output, /must be live or fake/);
});
