import test from 'node:test';
import assert from 'node:assert/strict';
import { fuse } from '../src/scoring/fuse.ts';
import { CLASSES, CATEGORIES, EXAMPLES, placeInClass } from '../src/scoring/baselines.ts';

const answer = (provider, frequencyClass, over = {}) => ({
  provider, model: 'test-model', eventType: 'Tornado', category: 'Weather', frequencyClass,
  confidence: 0.75, authenticity: 'original', description: 'A tornado.', evidence: ['a', 'b'], ...over,
});
const pair = (a: string, b: string, overA?: object, overB?: object) => fuse([answer('gemini', a, overA), answer('twelvelabs', b, overB)], 'Weather');

test('every category has an example for every class, and the ranges cover 0 to 100 with no gaps', () => {
  for (const category of CATEGORIES) for (const c of CLASSES) assert.ok(EXAMPLES[category][c.id], `${category}/${c.id}`);
  assert.equal(CLASSES[0].low, 0);
  assert.equal(CLASSES.at(-1).high, 100);
  for (let i = 1; i < CLASSES.length; i++) assert.equal(CLASSES[i].low, CLASSES[i - 1].high + 1);
});

test('a class always gives a whole number inside its own range', () => {
  for (const c of CLASSES) for (let conf = 0; conf <= 100; conf++) for (const evidence of [1, 2, 6]) {
    const { scoreX10 } = placeInClass(c.id, conf, evidence);
    assert.ok(Number.isInteger(scoreX10) && scoreX10 >= c.low && scoreX10 <= c.high);
  }
});

test('more confidence raises the score, except for common clips where it lowers it', () => {
  for (const c of CLASSES) {
    const unsure = placeInClass(c.id, 40, 2).scoreX10;
    const sure = placeInClass(c.id, 100, 2).scoreX10;
    if (c.id === 'common') assert.ok(sure < unsure);
    else assert.ok(sure > unsure, c.id);
  }
});

test('same class: starts at the middle and moves with confidence and evidence', () => {
  const middle = pair('rare', 'rare');
  assert.equal(middle.outcome, 'scored');
  assert.equal(middle.receipt.agreement, 'exact');
  assert.equal(middle.scoreX10, 77); // 70 + floor(14 x 50%)
  assert.equal(middle.receipt.score, 7.7);
  const strong = { confidence: 0.95, evidence: ['a', 'b', 'c'] };
  assert.equal(pair('rare', 'rare', strong, strong).scoreX10, 81); // 70 + floor(14 x 80%)
  // One model listing a lot of evidence does not lift the score alone.
  assert.equal(pair('rare', 'rare', { evidence: ['a', 'b', 'c', 'd'] }).scoreX10, 77);
});

test('neighbouring classes land between the two answers and closer to the lower one', () => {
  const result = pair('rare', 'uncommon');
  assert.equal(result.outcome, 'scored');
  assert.equal(result.receipt.agreement, 'adjacent');
  assert.equal(result.scoreX10, 65); // (2 x 5.9 + 7.7) / 3
  assert.equal(pair('uncommon', 'rare').scoreX10, 65);
});

test('classes more than one step apart go to a person with no score', () => {
  const result = pair('extreme', 'uncommon');
  assert.equal(result.outcome, 'needs_review');
  assert.equal(result.scoreX10, null);
  assert.equal(result.receipt.agreement, 'conflict');
  assert.equal(result.receipt.score, null);
  assert.match(result.message, /person needs to review.*disagree/);
});

test('one model alone is never scored, and the receipt shows what it said', () => {
  const result = fuse([answer('twelvelabs', 'extreme')], 'Weather');
  assert.equal(result.outcome, 'needs_review');
  assert.equal(result.scoreX10, null);
  assert.equal(result.receipt.agreement, 'single');
  assert.equal(result.receipt.models[0].frequencyClass, 'extreme');
  // An outage, not a verdict: the uploader may try again.
  for (const text of [result.message, result.receipt.steps.at(-1).value]) {
    assert.match(text, /unavailable/);
    assert.match(text, /submit/);
    assert.doesNotMatch(text, /person/);
  }
  assert.match(result.receipt.steps.at(-1).value, /would suggest 8\.9/);
});

test('no answers means unscorable, never a middle score', () => {
  assert.deepEqual({ ...fuse([], 'Weather'), message: '' }, { outcome: 'unscorable', scoreX10: null, receipt: null, message: '' });
});

test('footage either model doubts goes to a person', () => {
  for (const authenticity of ['screen_recording', 'edited_or_synthetic']) {
    const result = pair('rare', 'rare', {}, { authenticity });
    assert.equal(result.outcome, 'needs_review');
    assert.equal(result.scoreX10, null);
    assert.match(result.message, /original/);
  }
});

test('the category picks the examples but never the score', () => {
  const weather = pair('rare', 'rare');
  const other = pair('rare', 'rare', { category: 'Other' }, { category: 'Other' });
  assert.equal(weather.scoreX10, other.scoreX10);
  assert.equal(other.receipt.baseline.commonExample, EXAMPLES.Other.common);
  // When the models disagree, the uploader's choice decides only between their answers.
  assert.equal(pair('rare', 'rare', { category: 'Other' }).receipt.category, 'Weather');
});

test('the same answers always give the same receipt, ending with the score', () => {
  const one = pair('uncommon', 'rare');
  assert.deepEqual(one, pair('uncommon', 'rare'));
  assert.deepEqual(one.receipt.steps.at(-1), { label: 'Final score', value: '6.5' });
  for (const step of one.receipt.steps) assert.ok(typeof step.label === 'string' && typeof step.value === 'string');
});
