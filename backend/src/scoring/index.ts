import { probe } from './fingerprint.ts';
import { makeProxy } from './proxy.ts';
import { askGemini } from './gemini.ts';
import { askTwelveLabs } from './twelvelabs.ts';
import { CATEGORIES } from './baselines.ts';
import { fuse } from './fuse.ts';
import { sha256File } from './fingerprint.ts';
import { CLASSES, EXAMPLES } from './baselines.ts';
import config from '../config.ts';

// Scores one clip. A failure becomes an outcome that does not pay, except one:
// a copy that ran out of time, or was killed by the host, throws, because it says
// nothing about the video and the pipeline tries again. `deps` exists so tests can replace the models.
type Deps =
  | { prepare?: typeof prepareClip; gemini?: typeof askGemini; twelvelabs?: typeof askTwelveLabs }
  | ReturnType<typeof fakeModels>;
type Job = { filePath: string; declaredCategory?: string | null; onStage?: (stage: string, state: string) => unknown };

// ---- the fake, for running the whole flow locally (ANALYZER=fake) -------------
// Readings are made up from the file's hash, so the same file always gets the
// same answer and different files land on different levels. Nothing is sent
// anywhere. config.ts refuses it in production.
const sleep = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });

// What the two pretend models say about a file with this sha256.
function fakeReading(provider: 'gemini' | 'twelvelabs', sha256: string) {
  const byte = (i: number) => parseInt(sha256.slice(i * 2, i * 2 + 2), 16);
  // Of ten files: 6 agree, 1 is a class apart, 1 is held because the two are far
  // apart, and 2 are held because one judge is missing.
  const kind = byte(0) % 10;
  if ((kind === 8 && provider === 'gemini') || (kind === 9 && provider === 'twelvelabs')) return null;
  let index = byte(1) % CLASSES.length;
  if (provider === 'twelvelabs' && kind === 6) index = index < CLASSES.length - 1 ? index + 1 : index - 1;
  if (provider === 'twelvelabs' && kind === 7) index = (index + 2) % CLASSES.length;
  const category = CATEGORIES[byte(2) % CATEGORIES.length];
  const example = EXAMPLES[category][CLASSES[index].id];
  const eventType = example.split(/,| or /)[0].replace(/^(a|an|the) /, '');
  return {
    provider,
    model: 'fake-analyzer',
    eventType: eventType[0].toUpperCase() + eventType.slice(1),
    category,
    frequencyClass: CLASSES[index].id,
    confidence: (60 + (byte(provider === 'gemini' ? 3 : 4) % 36)) / 100,
    authenticity: 'original',
    description: `A made-up reading for local development: ${example}.`,
    evidence: ['This is not a real observation.', 'No model watched the clip.', 'The level comes from the file hash.']
      .slice(0, 1 + (byte(5) % 3)),
  };
}

if (config.analyzer.kind === 'fake') console.warn('[scoring] ANALYZER=fake: every score is made up. No model is called.');

function fakeModels(delayMs: number) {
  const model = (provider: 'gemini' | 'twelvelabs', delay: number) => async ({ sha256 }) => {
    await sleep(delay);
    const reading = fakeReading(provider, sha256);
    if (!reading) throw new Error('the fake judge is not answering for this file');
    return reading;
  };
  return {
    prepare: async (filePath: string) => ({ sha256: await sha256File(filePath) }),
    gemini: model('gemini', delayMs),
    twelvelabs: model('twelvelabs', delayMs * 2),
  };
}

async function analyzeClip({ filePath, declaredCategory, onStage }: Job, deps: Deps = {}) {
  const defaults: any = config.analyzer.kind === 'fake'
    ? fakeModels(config.analyzer.fakeDelayMs)
    : { prepare: prepareClip, gemini: askGemini, twelvelabs: askTwelveLabs };
  const { prepare, gemini, twelvelabs } = { ...defaults, ...deps };
  // Progress reporting must never stop or slow down the scoring.
  const report = (stage, state) => Promise.resolve()
    .then(() => onStage?.(stage, state))
    .catch((err) => console.error(`[scoring] onStage failed: ${err.message}`));

  await Promise.all([report('twelvelabs', 'running'), report('gemini', 'running')]);

  let proxy;
  try {
    proxy = await prepare(filePath);
  } catch (err) {
    console.error(`[scoring] could not prepare the clip: ${err.message}`);
    if (err.interrupted) throw err;
    await Promise.all([report('twelvelabs', 'error'), report('gemini', 'error'), report('scoring', 'skipped')]);
    const message = 'This video could not be read, so it has no score. Try exporting it again as MP4.';
    return { outcome: 'unscorable', scoreX10: null, receipt: null, message };
  }

  const ask = async (stage, model) => {
    try {
      const answer = await model(proxy);
      await report(stage, 'done');
      return answer;
    } catch (err) {
      console.error(`[scoring] ${stage} failed: ${err.message}`);
      await report(stage, 'error');
      return null;
    }
  };
  // Neither model sees the other's answer, or the uploader's title or category.
  const answers = (await Promise.all([ask('gemini', gemini), ask('twelvelabs', twelvelabs)])).filter(Boolean);

  await report('scoring', 'running');
  const result = fuse(answers, CATEGORIES.includes(declaredCategory) ? declaredCategory : null);
  await report('scoring', answers.length ? 'done' : 'error');
  return result;
}

async function prepareClip(filePath) {
  return makeProxy(filePath, await probe(filePath));
}

export { analyzeClip, fakeModels, fakeReading };
