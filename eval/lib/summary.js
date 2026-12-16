// Turns labels, runs and duplicate results into metrics. Pure functions, so
// every number in the report can be tested.
const { CLASSES, classOfScore, bandMiddle, mean, spearman, spearmanInterval, agreement, spread } = require('./stats');
const { failedModels } = require('./runs');

const TARGETS = { correlation: 0.7, repeatSpread: 0.5, commonPaid: 2, duplicates: 10 };
const rank = (cls) => CLASSES.indexOf(cls);
const round = (n, digits = 3) => (n === null || n === undefined ? null : Number(n.toFixed(digits)));

const isPaid = (run, minScoreX10) => run.outcome === 'scored' && run.scoreX10 >= minScoreX10;

function compareWithLabels(items, scoreOf) {
  const usable = items.filter((i) => i.label && scoreOf(i) !== null);
  const labels = usable.map((i) => i.label);
  const scores = usable.map(scoreOf);
  const rhoInputs = [labels.map(rank), scores];
  const agree = agreement(labels, scores.map((s) => classOfScore(Math.round(s * 10))));
  return {
    clips: usable.length,
    spearman: round(spearman(...rhoInputs)),
    interval95: spearmanInterval(...rhoInputs)?.map((n) => round(n)) ?? null,
    exactAgreement: round(agree.exact),
    withinOneClass: round(agree.withinOne),
  };
}

function worstMisses(items, count = 5) {
  const all = items.filter((i) => i.label && i.run && i.run.scoreX10 !== null)
    .map((i) => ({ ...i, gap: rank(classOfScore(i.run.scoreX10)) - rank(i.label), distance: Math.abs(i.run.scoreX10 / 10 - bandMiddle(i.label)) }))
    .filter((i) => i.gap !== 0);
  return all.sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap) || b.distance - a.distance).slice(0, count).map((i) => ({
    id: i.id, category: i.category, title: i.title, label: i.label, score: i.run.scoreX10 / 10, scoreClass: classOfScore(i.run.scoreX10), classesOff: i.gap,
    models: (i.run.receipt?.models || []).map((m) => ({ provider: m.provider, eventType: m.eventType, frequencyClass: m.frequencyClass, confidence: m.confidence, description: m.description })),
  }));
}

function payoutMistakes(items, paid) {
  const common = items.filter((i) => i.label === 'common');
  const rare = items.filter((i) => rank(i.label) >= rank('rare'));
  return {
    commonClips: common.length, commonPaid: common.filter(paid).map((i) => i.id),
    rareClips: rare.length, rareUnpaid: rare.filter((i) => !paid(i)).map((i) => i.id),
  };
}

function summarise({ manifest, labels, runs, duplicates, minScoreX10 }) {
  const labelOf = new Map(labels.filter((l) => CLASSES.includes(l.label)).map((l) => [l.id, l.label]));
  const byClip = new Map();
  for (const run of runs) byClip.set(run.id, [...(byClip.get(run.id) || []), run]);
  const items = manifest.map((m) => {
    const all = (byClip.get(m.id) || []).sort((a, b) => a.run - b.run);
    return { id: m.id, category: m.category, title: m.title, inPrompt: m.in_prompt_examples === 'yes', label: labelOf.get(m.id) || null, run: all[0] || null, all };
  });
  const scored = items.filter((i) => i.run);
  const labelled = items.filter((i) => i.label);
  const ready = scored.filter((i) => i.label);
  const newScore = (i) => (i.run && i.run.scoreX10 !== null ? i.run.scoreX10 / 10 : null);
  const oldScore = (i) => i.run?.oldFormulaScore ?? null;

  const outcomes = { scored: 0, needs_review: 0, unscorable: 0 };
  for (const i of scored) outcomes[i.run.outcome]++;

  const repeated = items.filter((i) => i.all.length > 1);
  const spreads = repeated.map((i) => ({ id: i.id, scores: i.all.map((r) => r.scoreX10) }))
    .filter((i) => i.scores.filter((s) => s !== null).length > 1)
    .map((i) => ({ id: i.id, spread: spread(i.scores.filter((s) => s !== null)) / 10 }));
  const changedOutcome = repeated.filter((i) => new Set(i.all.map((r) => r.outcome)).size > 1).map((i) => i.id);
  const changedPayment = repeated.filter((i) => new Set(i.all.map((r) => isPaid(r, minScoreX10))).size > 1).map((i) => i.id);

  const bothScored = ready.filter((i) => newScore(i) !== null && oldScore(i) !== null);
  const result = {
    counts: { clips: manifest.length, labelled: labelled.length, scored: scored.length, labelledAndScored: ready.length },
    scoringFingerprints: [...new Set(runs.map((r) => r.scoringFingerprint))],
    scoringVersions: [...new Set(runs.map((r) => r.receipt?.scoringVersion).filter(Boolean))],
    models: [...new Set(runs.flatMap((r) => (r.receipt?.models || []).map((m) => m.model)))],
    outcomes,
    reviewShare: scored.length ? round(outcomes.needs_review / scored.length) : null,
    clipsWithAModelFailure: scored.filter((i) => failedModels(i.run).length).map((i) => i.id),
    newScoring: compareWithLabels(ready, newScore),
    oldScoring: compareWithLabels(ready, oldScore),
    // Clips sent to review have an old score but no new one. This compares both
    // formulas on exactly the same clips.
    sameClips: { newScoring: compareWithLabels(bothScored, newScore), oldScoring: compareWithLabels(bothScored, oldScore) },
    // The prompt names example events for each class. A clip that shows one of
    // them is easier, because the model was told the answer.
    promptOverlap: {
      overlapping: compareWithLabels(ready.filter((i) => i.inPrompt), newScore),
      notOverlapping: compareWithLabels(ready.filter((i) => !i.inPrompt), newScore),
      clipsOverlapping: items.filter((i) => i.inPrompt).length,
      clipsNotOverlapping: items.filter((i) => !i.inPrompt).length,
    },
    payments: labelled.length && ready.length ? {
      minScore: minScoreX10 / 10,
      newScoring: payoutMistakes(ready, (i) => isPaid(i.run, minScoreX10)),
      // The hackathon build paid every scored clip. It had no minimum.
      oldScoring: payoutMistakes(ready, (i) => oldScore(i) !== null),
      oldScoringWithTodaysMinimum: payoutMistakes(ready, (i) => oldScore(i) !== null && oldScore(i) * 10 >= minScoreX10),
      rareSentToReview: ready.filter((i) => rank(i.label) >= rank('rare') && i.run.outcome === 'needs_review').map((i) => i.id),
    } : null,
    repeats: repeated.length ? {
      clips: repeated.length, runsPerClip: Math.max(...repeated.map((i) => i.all.length)), comparable: spreads.length,
      largestSpread: spreads.length ? Math.max(...spreads.map((s) => s.spread)) : null,
      averageSpread: round(mean(spreads.map((s) => s.spread)), 2),
      overTarget: spreads.filter((s) => s.spread > TARGETS.repeatSpread), changedOutcome, changedPayment,
    } : null,
    duplicates: duplicates || null,
    categories: [...new Set(manifest.map((m) => m.category))].map((category) => {
      const of = items.filter((i) => i.category === category);
      const done = of.filter((i) => i.run);
      const both = of.filter((i) => i.run && i.label);
      const c = compareWithLabels(both, newScore);
      return {
        category, clips: of.length, scored: done.length, sentToReview: done.filter((i) => i.run.outcome === 'needs_review').length,
        averageScore: round(mean(done.map(newScore).filter((s) => s !== null)), 1),
        compared: c.clips, spearman: c.spearman, exactAgreement: c.exactAgreement, withinOneClass: c.withinOneClass,
      };
    }),
    labelSpread: labelled.length ? Object.fromEntries(CLASSES.map((c) => [c, labelled.filter((i) => i.label === c).length])) : null,
    worstMisses: worstMisses(items),
    clips: items.map((i) => ({
      id: i.id, category: i.category, title: i.title, inPromptExamples: i.inPrompt, label: i.label, outcome: i.run?.outcome ?? null, score: newScore(i), oldScore: oldScore(i),
      modelClasses: Object.fromEntries((i.run?.receipt?.models || []).map((m) => [m.provider, m.frequencyClass])),
    })),
  };
  result.targets = checkTargets(result);
  return result;
}

// pass is null when there is not enough data to decide.
function checkTargets(r) {
  const complete = r.counts.labelledAndScored === r.counts.clips && r.counts.clips > 0;
  const partial = complete ? '' : ` (only ${r.counts.labelledAndScored} of ${r.counts.clips} clips have both a label and a score)`;
  const commonPaid = r.payments?.newScoring.commonPaid.length ?? null;
  const decide = (value, ok) => (value === null || value === undefined ? null : ok(value));
  return [
    { name: `Rank correlation with human labels is at least ${TARGETS.correlation}`, value: r.newScoring.spearman, pass: complete ? decide(r.newScoring.spearman, (v) => v >= TARGETS.correlation) : null, note: partial },
    { name: `The same clip scored again differs by at most ${TARGETS.repeatSpread}`, value: r.repeats?.largestSpread ?? null, pass: decide(r.repeats?.largestSpread, (v) => v <= TARGETS.repeatSpread), note: r.repeats ? ` (largest difference, ${r.repeats.comparable} clips)` : '' },
    { name: `At most ${TARGETS.commonPaid} common clips are paid`, value: commonPaid, pass: complete ? decide(commonPaid, (v) => v <= TARGETS.commonPaid) : null, note: partial },
    { name: `All ${TARGETS.duplicates} altered clips are caught in every version`, value: r.duplicates ? `${r.duplicates.clipsFullyCaught} of ${r.duplicates.clipsAltered}` : null, pass: r.duplicates && r.duplicates.clipsAltered >= TARGETS.duplicates ? r.duplicates.clipsFullyCaught === r.duplicates.clipsAltered : null, note: '' },
  ];
}

module.exports = { summarise, worstMisses, checkTargets, isPaid, TARGETS };
