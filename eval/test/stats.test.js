const test = require('node:test');
const assert = require('node:assert/strict');
const { ranks, spearman, spearmanInterval, agreement, classOfScore, bandMiddle, spread, shuffled } = require('../lib/stats');

const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) < tolerance, `${a} is not close to ${b}`);

test('ranks share the average position when values tie', () => {
  assert.deepEqual(ranks([10, 20, 20, 30]), [1, 2.5, 2.5, 4]);
  assert.deepEqual(ranks([5, 5, 5]), [2, 2, 2]);
  assert.deepEqual(ranks([3, 1, 2]), [3, 1, 2]);
});

test('spearman matches known values', () => {
  near(spearman([1, 2, 3, 4], [10, 20, 30, 400]), 1); // any rising curve is 1
  near(spearman([1, 2, 3, 4], [4, 3, 2, 1]), -1);
  // Textbook IQ and TV hours example: rho = -29/165.
  near(spearman([106, 100, 86, 101, 99, 103, 97, 113, 112, 110], [7, 27, 2, 50, 28, 29, 20, 12, 6, 17]), -29 / 165);
  // Ranks 1.5 1.5 3.5 3.5 against 1 2 3 4: 4 / sqrt(4 * 5).
  near(spearman([1, 1, 2, 2], [1, 2, 3, 4]), 4 / Math.sqrt(20));
});

test('spearman has no value when one side never varies or data is too short', () => {
  assert.equal(spearman([1, 2, 3], [5, 5, 5]), null);
  assert.equal(spearman([1, 2], [1, 2]), null);
  assert.throws(() => spearman([1, 2, 3], [1, 2]));
});

test('the interval is repeatable and contains the estimate', () => {
  const xs = Array.from({ length: 30 }, (_, i) => i);
  const ys = xs.map((x) => x + (x % 5) * 3);
  const [low, high] = spearmanInterval(xs, ys);
  const rho = spearman(xs, ys);
  assert.ok(low <= rho && rho <= high);
  assert.deepEqual(spearmanInterval(xs, ys), [low, high]);
  assert.equal(spearmanInterval([1, 2, 3], [1, 2, 3]), null);
});

test('scores fall in the published bands', () => {
  for (const [score, cls] of [[0, 'common'], [49, 'common'], [50, 'uncommon'], [69, 'uncommon'], [70, 'rare'], [84, 'rare'], [85, 'extreme'], [94, 'extreme'], [95, 'once_in_a_lifetime'], [100, 'once_in_a_lifetime']]) {
    assert.equal(classOfScore(score), cls);
  }
  assert.equal(bandMiddle('rare'), 7.7);
});

test('the bands are the ones the scoring module uses', () => {
  const { CLASSES: live } = require('../../backend/src/scoring/baselines.ts');
  const { CLASSES, BANDS } = require('../lib/stats');
  assert.deepEqual(live.map((c) => c.id), CLASSES);
  assert.deepEqual(live.map((c) => [c.low, c.high]), BANDS);
});

test('agreement counts exact and neighbouring classes', () => {
  assert.deepEqual(agreement(['common', 'rare', 'extreme', 'common'], ['common', 'uncommon', 'common', 'rare']), { n: 4, exact: 0.25, withinOne: 0.5 });
  assert.deepEqual(agreement([], []), { n: 0, exact: null, withinOne: null });
});

test('spread and shuffle', () => {
  assert.equal(spread([71, 75, 73]), 4);
  const items = Array.from({ length: 20 }, (_, i) => i);
  assert.deepEqual(shuffled(items, 7), shuffled(items, 7));
  assert.notDeepEqual(shuffled(items, 7), items);
  assert.deepEqual([...shuffled(items, 7)].sort((a, b) => a - b), items);
});
