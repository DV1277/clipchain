const { CLASSES, classIndex, baselineFor, placeInClass, asScore } = require('./baselines');

const SCORING_VERSION = '2.0';
const NAMES = { gemini: 'Gemini', twelvelabs: 'TwelveLabs' };
const AUTHENTICITY_TEXT = {
  original: 'original camera footage',
  screen_recording: 'a recording of a screen',
  edited_or_synthetic: 'edited or computer-made footage',
};

const name = (answer) => NAMES[answer.provider];
const missingModel = (answer) => (answer.provider === 'gemini' ? NAMES.twelvelabs : NAMES.gemini);
const percent = (answer) => Math.round(answer.confidence * 100);
const classOf = (answer) => CLASSES[classIndex(answer.frequencyClass)];
const range = (c) => `${asScore(c.low)} to ${asScore(c.high)}`;
const signed = (n) => (n >= 0 ? `+ ${n}` : `- ${-n}`);

// Combines the models' answers into an outcome and a receipt. Pure function:
// the same answers always give the same result.
function fuse(answers, declaredCategory) {
  if (!answers.length) {
    return { outcome: 'unscorable', scoreX10: null, receipt: null, message: 'Neither AI model could analyse this clip, so it has no score. Please try again later.' };
  }

  const steps = [];
  const step = (label, value) => steps.push({ label, value });
  for (const a of answers) {
    const c = classOf(a);
    step(`${name(a)} said`, `${a.eventType}: ${c.label} (${range(c)}), ${percent(a)}% sure, ${a.evidence.length} ${a.evidence.length === 1 ? 'observation' : 'observations'}`);
  }

  const category = chooseCategory(answers, declaredCategory, step);
  const agreement = agreementOf(answers);
  let scoreX10 = null;
  const reasons = [];

  if (agreement === 'single') {
    step('Agreement', `${missingModel(answers[0])} did not give an answer, so nothing confirms what ${name(answers[0])} said.`);
    scoreX10 = scoreSameClass(answers, step);
  } else if (agreement === 'exact') {
    step('Agreement', `Both models chose ${classOf(answers[0]).label}.`);
    scoreX10 = scoreSameClass(answers, step);
  } else if (agreement === 'adjacent') {
    const [lower, higher] = byClass(answers).map(classOf);
    step('Agreement', `The models chose neighbouring classes, ${lower.label} and ${higher.label}. The score lands between them, closer to the lower one.`);
    scoreX10 = scoreAdjacent(answers, step);
  } else {
    const [lower, higher] = byClass(answers).map(classOf);
    step('Agreement', `The models disagree by more than one class (${lower.label} and ${higher.label}). No score is calculated from answers this far apart.`);
    reasons.push('the two AI models disagree about how rare it is');
  }

  const doubtful = answers.filter((a) => a.authenticity !== 'original');
  if (doubtful.length) {
    step('Authenticity', `${doubtful.map((a) => `${name(a)} thinks this is ${AUTHENTICITY_TEXT[a.authenticity]}`).join('. ')}.`);
    reasons.push('it may not be original camera footage');
  } else {
    step('Authenticity', answers.length > 1 ? 'Both models think this is original camera footage.' : `${name(answers[0])} thinks this is original camera footage.`);
  }

  const receipt = { scoringVersion: SCORING_VERSION, models: answers, agreement, category, baseline: baselineFor(category), steps, scoreX10: null, score: null };

  // One model missing is an outage, not a verdict on the clip, so the uploader
  // is told to try again instead of waiting for a person.
  if (agreement === 'single') {
    step('Result', `No final score, because ${missingModel(answers[0])} was unavailable. ${name(answers[0])} alone would suggest ${asScore(scoreX10)}. Nothing was paid, and the clip can be submitted again later.`);
    return { outcome: 'needs_review', scoreX10: null, receipt, message: 'One of the two AI models was unavailable, so this clip has no final score. Nothing was paid, and you can submit the clip again later.' };
  }

  if (reasons.length) {
    if (scoreX10 !== null) step('Provisional score', `${asScore(scoreX10)}. Not final: a person has to review this clip, and nothing is paid until then.`);
    else step('Result', 'No score. A person has to review this clip.');
    return { outcome: 'needs_review', scoreX10: null, receipt, message: `A person needs to review this clip because ${reasons.join(' and ')}.` };
  }

  step('Final score', asScore(scoreX10));
  receipt.scoreX10 = scoreX10;
  receipt.score = scoreX10 / 10;
  return { outcome: 'scored', scoreX10, receipt, message: null };
}

const byClass = (answers) => [...answers].sort((a, b) => classIndex(a.frequencyClass) - classIndex(b.frequencyClass));

function agreementOf(answers) {
  if (answers.length === 1) return 'single';
  const gap = Math.abs(classIndex(answers[0].frequencyClass) - classIndex(answers[1].frequencyClass));
  if (gap === 0) return 'exact';
  return gap === 1 ? 'adjacent' : 'conflict';
}

// The category only selects which examples the receipt shows. It never changes
// the score, so a wrong category cannot raise a payout.
function chooseCategory(answers, declared, step) {
  const named = [...new Set(answers.map((a) => a.category))];
  if (named.length === 1) {
    const note = declared && declared !== named[0] ? ` The uploader chose ${declared}.` : '';
    step('Category', `${named[0]}.${note} The category picks the examples shown for comparison. It does not change the score.`);
    return named[0];
  }
  const chosen = named.includes(declared) ? declared : named[0];
  step('Category', `The models named ${named.join(' and ')}. Using ${chosen}${chosen === declared ? ', which the uploader also chose' : ''}. The category does not change the score.`);
  return chosen;
}

function explainPlace(c, confidence, place) {
  const total = 50 + (confidence - 75) + place.evidencePoints;
  const parts = [`Start at 50`, `${signed(confidence - 75)} because confidence is ${confidence}% (75% is neutral)`];
  if (place.evidencePoints > 0) parts.push(`${signed(place.evidencePoints)} for at least 3 observations`);
  if (place.evidencePoints < 0) parts.push(`${signed(place.evidencePoints)} for fewer than 2 observations`);
  const support = Math.min(90, Math.max(10, total));
  const limited = support === total ? '' : `, limited to ${support}`;
  const flip = c.id === 'common' ? ` For Common clips more certainty means a lower score, so this becomes 100 - ${support} = ${place.position}.` : '';
  return `${parts.join(', ')} = ${total}${limited}.${flip} ${place.position}% of the way from ${asScore(c.low)} to ${asScore(c.high)}, rounded down, is ${asScore(place.scoreX10)}.`;
}

// One class: average the confidence, and count the evidence of the model that
// listed the least, so one talkative model cannot lift the score alone.
function scoreSameClass(answers, step) {
  const c = classOf(answers[0]);
  const confidence = Math.floor(answers.reduce((sum, a) => sum + percent(a), 0) / answers.length);
  const place = placeInClass(c.id, confidence, Math.min(...answers.map((a) => a.evidence.length)));
  step('Class range', `${c.label} clips score ${range(c)}. ${c.meaning}`);
  if (answers.length > 1) step('Average confidence', `${confidence}%`);
  step('Place in the range', explainPlace(c, confidence, place));
  return place.scoreX10;
}

// Neighbouring classes: score each answer on its own, then count the lower one
// twice. An uncertain jump to a higher class should not pay like a certain one.
function scoreAdjacent(answers, step) {
  const [lower, higher] = byClass(answers).map((a) => {
    const c = classOf(a);
    const place = placeInClass(c.id, percent(a), a.evidence.length);
    step(`${name(a)} alone`, explainPlace(c, percent(a), place));
    return place.scoreX10;
  });
  const scoreX10 = Math.floor((2 * lower + higher) / 3);
  step('Combine', `(2 x ${asScore(lower)} + ${asScore(higher)}) / 3, rounded down: ${asScore(scoreX10)}`);
  return scoreX10;
}

module.exports = { fuse, SCORING_VERSION };
