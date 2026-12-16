const test = require('node:test');
const assert = require('node:assert/strict');
const { summarise } = require('../lib/summary');
const { oldFormula } = require('../lib/runs');
const { parseCsv, toCsv } = require('../lib/csv');

const receipt = (gemini) => ({ scoringVersion: '2.0', models: [{ provider: 'gemini', model: 'g', eventType: 'event', frequencyClass: gemini, confidence: 0.9, description: '' }] });
const run = (id, n, scoreX10, outcome = 'scored', cls = 'common') => ({ id, run: n, outcome, scoreX10, receipt: receipt(cls), oldFormulaScore: oldFormula(receipt(cls)), scoringFingerprint: 'x', stages: {} });
const manifest = ['a', 'b', 'c', 'd'].map((id) => ({ id, category: 'Other', title: `Clip ${id}` }));
const labels = [['a', 'common'], ['b', 'common'], ['c', 'rare'], ['d', 'extreme']].map(([id, label]) => ({ id, label }));
const runs = [run('a', 1, 20), run('a', 2, 28), run('b', 1, 65), run('c', 1, null, 'needs_review', 'rare'), run('d', 1, 90, 'scored', 'extreme')];
const base = { manifest, labels, runs, duplicates: null, minScoreX10: 60 };

test('the old formula is rarity x 0.7 + 1.5, with the class middle as rarity', () => {
  assert.equal(oldFormula(receipt('extreme')), 7.8); // 8.95 * 0.7 + 1.5 = 7.765
  assert.equal(oldFormula(receipt('common')), 3.2); // 2.45 * 0.7 + 1.5 = 3.215
  assert.equal(oldFormula(null), null);
  assert.equal(oldFormula({ models: [{ provider: 'twelvelabs', frequencyClass: 'rare' }] }), null);
});

test('wrong payments are counted from labels, and review is not payment', () => {
  const { payments } = summarise(base);
  assert.deepEqual(payments.newScoring, { commonClips: 2, commonPaid: ['b'], rareClips: 2, rareUnpaid: ['c'] });
  assert.deepEqual(payments.rareSentToReview, ['c']);
  assert.equal(payments.oldScoring.commonPaid.length, 2); // no minimum then
  assert.equal(payments.oldScoringWithTodaysMinimum.commonPaid.length, 0);
});

test('a clip in review is left out of the new correlation, not scored as zero', () => {
  const r = summarise(base);
  assert.equal(r.newScoring.clips, 3);
  assert.equal(r.oldScoring.clips, 4);
  assert.equal(r.sameClips.oldScoring.clips, 3);
  assert.equal(r.reviewShare, 0.25);
});

test('repeat spread is in points and compares with the target', () => {
  const r = summarise(base);
  assert.equal(r.repeats.largestSpread, 0.8);
  assert.equal(r.targets[1].pass, false);
});

test('without labels every label metric is empty and no target passes', () => {
  const r = summarise({ ...base, labels: [] });
  assert.equal(r.newScoring.spearman, null);
  assert.equal(r.newScoring.exactAgreement, null);
  assert.equal(r.payments, null);
  assert.equal(r.labelSpread, null);
  assert.deepEqual(r.worstMisses, []);
  assert.equal(r.targets[0].pass, null);
  assert.equal(r.targets[2].pass, null);
});

test('partial labels never decide a target', () => {
  const r = summarise({ ...base, labels: labels.slice(0, 3) });
  assert.equal(r.targets[0].pass, null);
  assert.equal(r.targets[2].pass, null);
});

test('worst misses are ordered by how many classes off', () => {
  const r = summarise({ ...base, runs: [run('a', 1, 90), run('b', 1, 65), run('c', 1, 72), run('d', 1, 90)] });
  assert.deepEqual(r.worstMisses.map((m) => [m.id, m.classesOff]), [['a', 3], ['b', 1]]);
});

test('csv survives commas, quotes and new lines', () => {
  const rows = [{ a: 'x, "y"', b: 'line\nbreak' }, { a: '', b: 'é' }];
  assert.deepEqual(parseCsv(toCsv(['a', 'b'], rows)), rows);
});

test('clips that match a prompt example are also reported apart', () => {
  const marked = manifest.map((m) => ({ ...m, in_prompt_examples: m.id === 'a' ? 'yes' : 'no' }));
  const { promptOverlap } = summarise({ ...base, manifest: marked });
  assert.equal(promptOverlap.clipsOverlapping, 1);
  assert.equal(promptOverlap.overlapping.clips, 1);
  assert.equal(promptOverlap.notOverlapping.clips, 2); // b and d, c is in review
});
