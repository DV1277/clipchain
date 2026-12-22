#!/usr/bin/env node
// Writes eval/results.json and eval/REPORT.md from what is on disk.
//   node eval/report.js
// Exits with 2 if a target is missed, so a script can notice.
const fs = require('fs');
const config = require('../backend/src/config.ts').default;
const { writeFileSafely } = require('./lib/csv');
const { PATHS, readManifest, readLabels, main } = require('./lib/common');
const { readAllRuns, scoringFingerprint } = require('./lib/runs');
const { summarise } = require('./lib/summary');

const EMPTY = 'not measured';
const show = (v) => (v === null || v === undefined ? EMPTY : String(v));
const percent = (v) => (v === null || v === undefined ? EMPTY : `${Math.round(v * 100)}%`);
const nice = (cls) => cls.replace(/_/g, ' ');
const list = (ids) => (ids.length ? ids.join(', ') : 'none');
const safe = (s) => String(s ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|');
const verdict = (pass) => (pass === null ? 'NOT DECIDED' : pass ? 'PASS' : 'FAIL');
const table = (head, rows) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.map(safe).join(' | ')} |`).join('\n');

function markdown(r) {
  const out = ['# Scoring evaluation', ''];
  const say = (...lines) => out.push(...lines, '');
  say(`Generated ${r.generatedAt.slice(0, 10)} by \`node eval/report.js\`. Scoring version ${list(r.scoringVersions)}, models ${list(r.models)}.`);
  if (r.warnings.length) say('## Read this first', '', ...r.warnings.map((w) => `- ${w}`));

  say('## Targets', '', table(['Target', 'Result', 'Verdict'], r.targets.map((t) => [t.name, `${show(t.value)}${t.note}`, verdict(t.pass)])));

  say('## Old and new scoring', '',
    `${r.counts.labelled ? 'The labels were made by one person who did not see any score.' : 'There are no labels yet, so nothing is compared.'} The old column is a **reconstruction** of the hackathon formula: Gemini rarity x 0.7 + 1.5, because the TwelveLabs half always fell back to 0.5. The new prompt returns a class and not a number, so the middle of that class's score band stands in for the old Gemini number. It was not produced by running the old code.`, '',
    table(['', 'New', 'Old (reconstructed)'], [
      ['Clips compared', r.newScoring.clips, r.oldScoring.clips],
      ['Spearman rank correlation', show(r.newScoring.spearman), show(r.oldScoring.spearman)],
      ['95% interval', r.newScoring.interval95?.join(' to ') ?? EMPTY, r.oldScoring.interval95?.join(' to ') ?? EMPTY],
      ['Same class as the label', percent(r.newScoring.exactAgreement), percent(r.oldScoring.exactAgreement)],
      ['Within one class', percent(r.newScoring.withinOneClass), percent(r.oldScoring.withinOneClass)],
      [`Correlation on the same ${r.sameClips.newScoring.clips} clips`, show(r.sameClips.newScoring.spearman), show(r.sameClips.oldScoring.spearman)],
    ]), '',
    'Clips sent to review have no final score, so they are not in the new column.');

  const overlap = r.promptOverlap;
  say('## Clips that match an example in the prompt', '',
    `The scoring prompt lists example events for each class, such as "a tornado clearly touching the surface". ${overlap.clipsOverlapping} of the ${r.counts.clips} clips closely match one of those examples, so the models were nearly told the answer. The other ${overlap.clipsNotOverlapping} are the fairer test. The marks are in the in_prompt_examples column of the manifest.`, '',
    table(['New scoring', 'Clips compared', 'Correlation', '95% interval', 'Same class', 'Within one class'], [
      ['All clips', r.newScoring], ['Matches a prompt example', overlap.overlapping], ['No match', overlap.notOverlapping],
    ].map(([name, c]) => [name, c.clips, show(c.spearman), c.interval95?.join(' to ') ?? EMPTY, percent(c.exactAgreement), percent(c.withinOneClass)])), '',
    'With this few unmatched clips the correlation can move a lot by chance, so read it together with its interval.');

  say('## Who gets paid', '');
  if (r.payments) {
    const row = (name, p) => [name, `${p.commonPaid.length} of ${p.commonClips}`, `${p.rareUnpaid.length} of ${p.rareClips}`];
    say(table(['Rule', 'Common clips paid', 'Rare or better clips not paid'], [
      row(`New scoring, minimum ${r.payments.minScore.toFixed(1)}`, r.payments.newScoring),
      row('Old scoring as it was (it had no minimum)', r.payments.oldScoring),
      row(`Old scoring with today's minimum of ${r.payments.minScore.toFixed(1)}`, r.payments.oldScoringWithTodaysMinimum),
    ]), '',
    `Common clips paid by the new scoring: ${list(r.payments.newScoring.commonPaid)}. Rare or better clips not paid: ${list(r.payments.newScoring.rareUnpaid)}. Of those, waiting for a person to review: ${list(r.payments.rareSentToReview)}.`);
  } else say('Not measured: this needs human labels and scores.');

  say('## Outcomes', '', r.counts.scored
    ? `Of ${r.counts.scored} clips, ${r.outcomes.scored} got a score, ${r.outcomes.needs_review} went to review (${percent(r.reviewShare)}) and ${r.outcomes.unscorable} could not be scored. Clips where a model gave no answer: ${list(r.clipsWithAModelFailure)}.`
    : 'No clip has been scored yet.');

  say('## Repeat runs', '', r.repeats
    ? `${r.repeats.clips} clips were scored up to ${r.repeats.runsPerClip} times. For the ${r.repeats.comparable} with at least two scores, the largest difference was ${show(r.repeats.largestSpread)} and the average ${show(r.repeats.averageSpread)}. Over the target: ${list(r.repeats.overTarget.map((s) => `${s.id} (${s.spread})`))}. Outcome changed between runs: ${list(r.repeats.changedOutcome)}. Payment changed between runs: ${list(r.repeats.changedPayment)}.`
    : 'Not measured yet.');

  say('## Duplicates', '');
  if (r.duplicates) {
    const d = r.duplicates;
    say(`${d.clipsFullyCaught} of ${d.clipsAltered} clips were caught in every altered version (${d.copiesCaught} of ${d.copiesMade} copies). A copy is caught when its similarity is at least ${d.threshold}.`, '',
      table(['Change', 'Caught', 'Lowest similarity'], d.byChange.map((c) => [c.change, `${c.caught} of ${c.made}`, c.lowestSimilarity.toFixed(3)])), '',
      `False matches between different clips: ${d.falseMatches.length} in ${d.differentPairs} pairs of ${d.differentClips} clips. The closest different pair reached ${d.closestDifferentPairs[0]?.similarity.toFixed(3) ?? EMPTY}. Altered copies that also matched some other clip: ${d.copiesMatchingAnotherClip.length}.`, '',
      'Not tested: mirrored, rotated, re-filmed or sped-up copies, and several changes at once.');
  } else say('Not measured yet.');

  say('## By category', '', table(
    ['Category', 'Clips', 'Scored or reviewed', 'Sent to review', 'Average score', 'Correlation', 'Same class', 'Within one'],
    r.categories.map((c) => [c.category, c.clips, c.scored, c.sentToReview, show(c.averageScore), show(c.spearman), percent(c.exactAgreement), percent(c.withinOneClass)]),
  ), '', 'About 10 clips per category is too few to compare categories with confidence.');

  say('## Worst misses', '');
  if (!r.worstMisses.length) say(r.counts.labelledAndScored ? 'Every final score fell in the same class as the label.' : 'Not measured: this needs human labels.');
  for (const m of r.worstMisses) {
    say(`**${m.id}, ${m.category}: ${safe(m.title)}.** The person said ${nice(m.label)}. The system gave ${m.score.toFixed(1)} (${nice(m.scoreClass)}), ${Math.abs(m.classesOff)} ${Math.abs(m.classesOff) === 1 ? 'class' : 'classes'} too ${m.classesOff > 0 ? 'high' : 'low'}. ${m.models.map((x) => `${x.provider} saw "${safe(x.eventType)}" and chose ${nice(x.frequencyClass)}`).join('; ')}.`);
  }

  say('## Every clip', '', table(['Clip', 'Category', 'Title', 'Label', 'Outcome', 'New', 'Old', 'Gemini', 'TwelveLabs'],
    r.clips.map((c) => [c.id, c.category, c.title, c.label ? nice(c.label) : '', c.outcome ? nice(c.outcome) : '', c.score ?? '', c.oldScore ?? '', nice(c.modelClasses.gemini ?? ''), nice(c.modelClasses.twelvelabs ?? '')])));

  say('## Limits of this test', '',
    '- One person made the labels. Another person could disagree.',
    '- The clips are public. The models may have seen some of them in training, which could make famous events easier.',
    '- Most clips match an example in the scoring prompt. See the section on that above.',
    '- The clips were chosen to cover a range of rarity. Real uploads will contain far more common clips.',
    '- "Rare" is a judgement about how often an event is filmed, not a measured frequency.');
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

main(async () => {
  const manifest = readManifest();
  const runs = readAllRuns().filter((r) => manifest.some((m) => m.id === r.id));
  const labels = readLabels();
  const duplicates = fs.existsSync(PATHS.duplicates) ? JSON.parse(fs.readFileSync(PATHS.duplicates, 'utf8')) : null;
  const summary = summarise({ manifest, labels, runs, duplicates, minScoreX10: config.bounty.minScoreX10 });

  const { counts } = summary;
  const warnings = [];
  if (!counts.labelled) warnings.push('There are no human labels yet. Every metric that needs them is empty. To label: `node eval/label/server.js`.');
  else if (counts.labelled < counts.clips) warnings.push(`Only ${counts.labelled} of ${counts.clips} clips have a human label.`);
  if (counts.scored < counts.clips) warnings.push(`Only ${counts.scored} of ${counts.clips} clips have been scored.`);
  if (summary.scoringFingerprints.length > 1) warnings.push('These results mix more than one version of the scoring code. Run `node eval/run.js --fresh`.');
  else if (runs.length && summary.scoringFingerprints[0] !== scoringFingerprint(config)) warnings.push('The scoring code or models changed after these results were made.');
  if (duplicates?.falseMatches.length) warnings.push(`The duplicate check wrongly matched ${duplicates.falseMatches.length} of ${duplicates.differentPairs} pairs of different clips. The targets do not cover this, but a real user would be refused.`);
  const result = { generatedAt: new Date().toISOString(), warnings, ...summary };

  writeFileSafely(PATHS.results, `${JSON.stringify(result, null, 2)}\n`);
  writeFileSafely(PATHS.report, `${markdown(result).trim()}\n`);
  for (const w of warnings) console.log(`Note: ${w}`);
  for (const t of result.targets) console.log(`${verdict(t.pass)}  ${t.name}: ${show(t.value)}${t.note}`);
  console.log('Wrote eval/results.json and eval/REPORT.md');
  if (result.targets.some((t) => t.pass === false)) process.exitCode = 2;
});
