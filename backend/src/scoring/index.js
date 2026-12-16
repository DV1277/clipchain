const { probe } = require('./fingerprint');
const { makeProxy } = require('./proxy');
const { askGemini } = require('./gemini');
const { askTwelveLabs } = require('./twelvelabs');
const { CATEGORIES } = require('./baselines');
const { fuse } = require('./fuse');

// Scores one clip. Always resolves: every failure becomes an outcome that does
// not pay. `deps` exists so tests can replace the models.
async function analyzeClip({ filePath, declaredCategory, onStage }, deps = {}) {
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
    return { outcome: 'unscorable', scoreX10: null, receipt: null, message: 'This video could not be read, so it has no score. Try exporting it again as MP4.' };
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

module.exports = { analyzeClip };
