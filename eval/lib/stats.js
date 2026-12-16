// Order matters: the position is the rank used for agreement and correlation.
const CLASSES = ['common', 'uncommon', 'rare', 'extreme', 'once_in_a_lifetime'];
// Score bands from the published scoring rules, in tenths of a point.
const BANDS = [[0, 49], [50, 69], [70, 84], [85, 94], [95, 100]];

const classOfScore = (scoreX10) => CLASSES[BANDS.findIndex(([, high]) => scoreX10 <= high)];
const bandMiddle = (cls) => { const [low, high] = BANDS[CLASSES.indexOf(cls)]; return (low + high) / 20; };

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// Ranks from 1, where equal values share the average of their positions.
function ranks(values) {
  const order = values.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const out = new Array(values.length);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    for (let k = i; k <= j; k++) out[order[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}

function pearson(xs, ys) {
  const mx = mean(xs);
  const my = mean(ys);
  let xy = 0; let xx = 0; let yy = 0;
  for (let i = 0; i < xs.length; i++) {
    xy += (xs[i] - mx) * (ys[i] - my);
    xx += (xs[i] - mx) ** 2;
    yy += (ys[i] - my) ** 2;
  }
  return xx && yy ? xy / Math.sqrt(xx * yy) : null; // null: one side never varies
}

// Spearman with ties. The 1 - 6*sum(d^2) shortcut is wrong when values tie,
// and five label classes over 60 clips tie constantly.
function spearman(xs, ys) {
  if (xs.length !== ys.length) throw new Error('spearman needs two lists of the same length');
  return xs.length < 3 ? null : pearson(ranks(xs), ranks(ys));
}

// Small seeded generator (mulberry32), so orders and intervals are repeatable.
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(items, seed) {
  const random = seeded(seed);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// 95% bootstrap interval: how far the correlation could move with other clips.
function spearmanInterval(xs, ys, { rounds = 2000, seed = 1 } = {}) {
  if (xs.length < 10) return null;
  const random = seeded(seed);
  const found = [];
  for (let r = 0; r < rounds; r++) {
    const pick = xs.map(() => Math.floor(random() * xs.length));
    const rho = spearman(pick.map((i) => xs[i]), pick.map((i) => ys[i]));
    if (rho !== null) found.push(rho);
  }
  if (!found.length) return null;
  found.sort((a, b) => a - b);
  return [found[Math.floor(found.length * 0.025)], found[Math.ceil(found.length * 0.975) - 1]];
}

// Share of pairs in the same class, and no more than one class apart.
function agreement(labels, predicted) {
  if (!labels.length) return { n: 0, exact: null, withinOne: null };
  const gaps = labels.map((l, i) => Math.abs(CLASSES.indexOf(l) - CLASSES.indexOf(predicted[i])));
  return {
    n: labels.length,
    exact: gaps.filter((g) => g === 0).length / gaps.length,
    withinOne: gaps.filter((g) => g <= 1).length / gaps.length,
  };
}

const spread = (scores) => Math.max(...scores) - Math.min(...scores);

module.exports = { CLASSES, BANDS, classOfScore, bandMiddle, mean, ranks, spearman, spearmanInterval, agreement, spread, seeded, shuffled };
