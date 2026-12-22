// The five rarity classes and the example events for each category. The model
// prompt, the score maths, the payout and the website all read this file, so
// what the models are told is exactly what people are shown.
//
// `meaning` is what the models are told. `plain` finishes the sentence
// "<Class> means ..." on the website.

export type FrequencyClass = 'common' | 'uncommon' | 'rare' | 'extreme' | 'once_in_a_lifetime';

// Order matters: position in this list is how far apart two classes are.
export const CLASSES = [
  { id: 'common', label: 'Common', low: 0, high: 49, meaning: 'Most people could film this any day by going to the right place.', plain: 'most people could film this any day by going to the right place' },
  { id: 'uncommon', label: 'Uncommon', low: 50, high: 69, meaning: 'Happens regularly, but you need some luck, timing or travel to film it.', plain: 'it happens regularly, but takes some luck, timing or travel to film' },
  { id: 'rare', label: 'Rare', low: 70, high: 84, meaning: 'Few people ever film this. It needs special conditions or a very lucky moment.', plain: 'few people ever film this' },
  { id: 'extreme', label: 'Extreme', low: 85, high: 94, meaning: 'Only a handful of good recordings appear worldwide in a typical year.', plain: 'only a handful of good recordings are thought to appear in a typical year' },
  { id: 'once_in_a_lifetime', label: 'Once in a lifetime', low: 95, high: 100, meaning: 'Recorded only a few times ever, or once in decades.', plain: 'recorded only a few times ever, or once in decades' },
] as const;

// One example per class, per category. These are editorial judgements about how
// often an event is filmed, not measured frequencies.
export const EXAMPLES: Record<string, Record<FrequencyClass, string>> = {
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

export const CATEGORIES = Object.keys(EXAMPLES);

export type RarityClass = (typeof CLASSES)[number];

/** The class a score from 0 to 10 falls in. */
export function classOfScore(score: number): RarityClass {
  const x10 = Math.round(score * 10);
  return [...CLASSES].reverse().find((c) => x10 >= c.low) ?? CLASSES[0];
}
