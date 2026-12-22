// Turns a frequency class into a score. The classes and examples themselves
// live in shared/rarity.ts, which the website reads too.
import { CLASSES, CATEGORIES, EXAMPLES } from '../../../shared/rarity.ts';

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

export { CLASSES, CATEGORIES, EXAMPLES, classIndex, baselineFor, placeInClass, asScore };
