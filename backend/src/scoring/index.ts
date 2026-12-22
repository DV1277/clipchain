import { probe } from './fingerprint.ts';
import { makeProxy } from './proxy.ts';
import { askGemini } from './gemini.ts';
import { askTwelveLabs } from './twelvelabs.ts';
import { CATEGORIES } from './baselines.ts';
import { fuse } from './fuse.ts';

// Scores one clip. Always resolves: every failure becomes an outcome that does
// not pay. `deps` exists so tests can replace the models.
type Deps = { prepare?: typeof prepareClip; gemini?: typeof askGemini; twelvelabs?: typeof askTwelveLabs };
type Job = { filePath: string; declaredCategory?: string | null; onStage?: (stage: string, state: string) => unknown };

async function analyzeClip({ filePath, declaredCategory, onStage }: Job, deps: Deps = {}) {
  const { prepare = prepareClip, gemini = askGemini, twelvelabs = askTwelveLabs } = deps;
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
    await Promise.all([report('twelvelabs', 'error'), report('gemini', 'error'), report('scoring', 'skipped')]);
    const message = err.interrupted
      ? 'This video was too much for our server to convert, so it has no score. Try a shorter clip, or one recorded in 1080p.'
      : 'This video could not be read, so it has no score. Try exporting it again as MP4.';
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

export { analyzeClip };
