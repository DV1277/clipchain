// What each frequency class means, in numbers and in examples. The prompt, the
// maths and the receipt all read this file, so what the models are told is
// exactly what people are shown.

// Order matters: position in this list is how far apart two classes are.
const CLASSES = [
  { id: 'common', label: 'Common', low: 0, high: 49, meaning: 'Most people could film this any day by going to the right place.' },
  { id: 'uncommon', label: 'Uncommon', low: 50, high: 69, meaning: 'Happens regularly, but you need some luck, timing or travel to film it.' },
  { id: 'rare', label: 'Rare', low: 70, high: 84, meaning: 'Few people ever film this. It needs special conditions or a very lucky moment.' },
  { id: 'extreme', label: 'Extreme', low: 85, high: 94, meaning: 'Only a handful of good recordings appear worldwide in a typical year.' },
  { id: 'once_in_a_lifetime', label: 'Once in a lifetime', low: 95, high: 100, meaning: 'Recorded only a few times ever, or once in decades.' },
];

// One example per class, per category. These are editorial judgements about how
// often an event is filmed, not measured frequencies.
const EXAMPLES = {
  'Natural Event': {
    common: 'ocean waves, a river, or a waterfall in normal flow',
    uncommon: 'a geyser erupting on schedule, or a small rockfall',
    rare: 'an active lava flow, a flash flood arriving, or a large landslide',
    extreme: 'a volcano exploding at close range, or a glacier calving on a huge scale',
    once_in_a_lifetime: 'a tsunami wave coming ashore, or a new volcanic island forming',
  },
  Weather: {
    common: 'rain, snowfall, fog, or distant lightning with no clear bolt',
    uncommon: 'a clear close lightning bolt, large hail, or a full double rainbow',
    rare: 'a tornado or waterspout clearly touching the surface',
    extreme: 'a violent tornado at close range, or several tornadoes at once',
    once_in_a_lifetime: 'ball lightning filmed clearly',
  },
  Wildlife: {
    common: 'pets, farm animals, city birds, or animals resting in a zoo',
    uncommon: 'a whale breaching, or a wild bear or big cat in the open',
    rare: 'a predator completing a hunt, or a wild birth',
    extreme: 'a critically endangered or almost never filmed species in the wild',
    once_in_a_lifetime: 'a species thought extinct, or behaviour never recorded before',
  },
  Astronomical: {
    common: 'the Moon, a sunset, or an ordinary starry sky',
    uncommon: 'a partial eclipse, a lunar eclipse, or a faint aurora',
    rare: 'the total phase of a solar eclipse, or a bright, fast-moving aurora',
    extreme: 'a fireball bright enough to light the ground',
    once_in_a_lifetime: 'a meteor airburst with a shock wave, or an object striking the ground',
  },
  Sports: {
    common: 'ordinary play, training, or a routine goal or basket',
    uncommon: 'a hole in one, a half-court basket, or a long-range goal',
    rare: 'a goal from the keeper\'s own half, or a perfect game being completed',
    extreme: 'a world record being set, or a trick landed for the first time',
    once_in_a_lifetime: 'a one-off moment in sports history that has never been repeated',
  },
  Other: {
    common: 'everyday life, people talking, traffic, or scenery',
    uncommon: 'a street performance of real skill, or a minor accident',
    rare: 'a building demolition, or a narrow escape from serious danger',
    extreme: 'a major bridge or building collapsing unexpectedly',
    once_in_a_lifetime: 'a historic event that people will study for decades',
  },
};

const CATEGORIES = Object.keys(EXAMPLES);

const classIndex = (id) => CLASSES.findIndex((c) => c.id === id);
const asScore = (x10) => (x10 / 10).toFixed(1);

function baselineFor(category) {
  return {
    category,
    commonExample: EXAMPLES[category].common,
    rareExample: EXAMPLES[category].rare,
    note: 'Each frequency class has a fixed score range. Clips start in the middle of the range and move with '
      + 'how sure the models are and how many things they could point to in the video.',
  };
}

// Turns one class plus its support into a number inside that class's range.
// Whole-number maths only, so the same answers always give the same score.
//
//   position = 50% + (confidence - 75%), then +10 or -10 for evidence,
//   kept between 10% and 90% of the range.
//
// For `common` the direction flips: being surer that something is ordinary
// must lower the score, not raise it.
function placeInClass(classId, confidencePercent, evidenceCount) {
  const { low, high } = CLASSES[classIndex(classId)];
  let evidencePoints = 0;
  if (evidenceCount >= 3) evidencePoints = 10;
  else if (evidenceCount < 2) evidencePoints = -10;
  const support = Math.min(90, Math.max(10, 50 + (confidencePercent - 75) + evidencePoints));
  const position = classId === 'common' ? 100 - support : support;
  return { scoreX10: low + Math.floor(((high - low) * position) / 100), position, evidencePoints };
}

module.exports = { CLASSES, CATEGORIES, EXAMPLES, classIndex, baselineFor, placeInClass, asScore };
