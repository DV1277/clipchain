import type { Metadata } from 'next'
import Link from 'next/link'
import { CLASSES, classOfScore } from '@shared/rarity'
import results from '../../../../../eval/results.json'
import { Matrix, Offsets, Strip, Targets, type TargetRow } from '@/site/accuracy/Charts'
import { Doc, Table } from '@/site/Doc'
import { REPO_URL } from '@/site/rules'

// Every number on this page is worked out from eval/results.json at build time.

export const metadata: Metadata = {
  title: 'How often it is right | Clipchain',
  description: 'The machine against one person on openly licensed test clips: where they agree, where they do not, and the targets it missed.',
}

const LEVELS = CLASSES.map((c) => c.label as string)
const levelIndex = (id: string) => CLASSES.findIndex((c) => c.id === id)
const levelName = (id: string) => LEVELS[levelIndex(id)]
const percent = (v: number) => `${Math.round(v * 100)}%`
const interval = (v: number[]) => `${v[0]} to ${v[1]}`
const judge = (provider: string) => (provider === 'gemini' ? 'Judge 1' : 'Judge 2')

const { clips, counts, outcomes, payments, repeats, duplicates, promptOverlap, newScoring, oldScoring, sameClips, categories, worstMisses, targets, warnings } = results

const measured = new Date(results.generatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const missed = targets.filter((t) => !t.pass).length
const minScore = payments.minScore

/** The number after "at least", "at most" or "All" in a target's name. */
const threshold = (name: string) => Number(name.match(/(?:at least|at most|all) ([\d.]+)/i)?.[1])

const [rank, repeat, common, copies] = targets
const targetRows: TargetRow[] = [
  { name: 'Puts clips in the same order as the person', value: Number(rank.value), shown: String(rank.value), target: threshold(rank.name), targetShown: `At least ${threshold(rank.name)}`, max: 1, maxShown: '1', pass: rank.pass },
  { name: 'Gives the same clip the same score again', value: Number(repeat.value), shown: `${repeat.value} points apart`, target: threshold(repeat.name), targetShown: `At most ${threshold(repeat.name)} apart`, max: 1, maxShown: '1', pass: repeat.pass },
  { name: 'Does not pay common clips', value: Number(common.value), shown: `${common.value} paid`, target: threshold(common.name), targetShown: `At most ${threshold(common.name)} paid`, max: payments.newScoring.commonClips, maxShown: `${payments.newScoring.commonClips}`, pass: common.pass },
  { name: 'Catches altered copies', value: duplicates.clipsFullyCaught, shown: `${duplicates.clipsFullyCaught} of ${duplicates.clipsAltered} clips`, target: threshold(copies.name), targetShown: `All ${threshold(copies.name)} clips`, max: duplicates.clipsAltered, maxShown: `${duplicates.clipsAltered}`, pass: copies.pass },
]

const scored = clips.flatMap((c) => (c.score === null ? [] : [{ ...c, score: c.score, machine: classOfScore(c.score).id as string }]))
const matrixRows = CLASSES.map((person) => ({
  level: person.label as string,
  counts: CLASSES.map((machine) => scored.filter((c) => c.label === person.id && c.machine === machine.id).length),
  held: clips.filter((c) => c.label === person.id && c.outcome === 'needs_review').length,
}))

const distances = scored.map((c) => levelIndex(c.machine) - levelIndex(c.label))
const offsetLabel = (n: number) => (n === 0 ? 'Same' : `${Math.abs(n)} ${n < 0 ? 'lower' : 'higher'}`)
const bars = Array.from({ length: Math.max(...distances) - Math.min(...distances) + 1 }, (_, i) => {
  const offset = Math.min(...distances) + i
  return { offset, label: offsetLabel(offset), count: distances.filter((d) => d === offset).length }
})
const lower = distances.filter((d) => d < 0).length
const higher = distances.filter((d) => d > 0).length

const wrongly = new Set([...payments.newScoring.commonPaid, ...payments.newScoring.rareUnpaid])
const dots = scored.map((c) => ({
  id: c.id,
  level: levelIndex(c.label),
  score: c.score,
  miss: wrongly.has(c.id),
  note: `${c.id}: ${c.title}. Person: ${levelName(c.label)}. Score ${c.score}.`,
}))

const ofCounts = (p: { commonPaid: string[]; commonClips: number; rareUnpaid: string[]; rareClips: number }) => [`${p.commonPaid.length} of ${p.commonClips}`, `${p.rareUnpaid.length} of ${p.rareClips}`]

export default function AccuracyPage() {
  return (
    <Doc
      title="Accuracy"
      lead={
        <>
          We scored {counts.clips} openly licensed clips and compared the machine with one person&apos;s labels. It missed {missed} of {targets.length} targets.
        </>
      }
      note={
        <>
          Treat a score as an opinion, not a measurement. Measured on {measured} with scoring version {results.scoringVersions.join(', ')}. <Link href="/scoring">How scoring works</Link>.
        </>
      }
      sections={[
        {
          id: 'targets',
          title: 'The targets',
          body: (
            <>
              <Targets rows={targetRows} />
              {warnings.length > 0 && (
                <p className="s-callout">
                  The test&apos;s own report says: &quot;{warnings.join(' ')}&quot;
                  {warnings.some((w) => w.includes('scoring code or models changed')) &&
                    ' The change was to the duplicate limit, which was tightened after a first pass wrongly matched different clips. The scoring and the labels were not changed after seeing the results.'}
                </p>
              )}
            </>
          ),
        },
        {
          id: 'agreement',
          title: 'Where they agree',
          body: (
            <>
              <p>
                Of {newScoring.clips} scored clips, the machine picked the person&apos;s level on {percent(newScoring.exactAgreement)} and was within one level on {percent(newScoring.withinOneClass)}. The other {outcomes.needs_review} were held for a person.
              </p>
              <Matrix levels={LEVELS} rows={matrixRows} />
            </>
          ),
        },
        {
          id: 'direction',
          title: 'Which way',
          body: (
            <>
              <p>
                When the two differed, the machine was usually lower: {lower} clips lower, {higher} higher.
              </p>
              <Offsets bars={bars} />
            </>
          ),
        },
        {
          id: 'paid',
          title: 'Who gets paid',
          body: (
            <>
              <p>
                With a minimum score of {minScore.toFixed(1)}, {payments.newScoring.commonPaid.length} of {payments.newScoring.commonClips} clips the person called common would be paid, and {payments.newScoring.rareUnpaid.length} of {payments.newScoring.rareClips} they called rare or better would not.
              </p>
              <Strip levels={LEVELS} dots={dots} line={minScore} lineShown={minScore.toFixed(1)} />
              <Table
                caption="Who gets paid under each rule"
                head={['Rule', 'Common clips paid', 'Rare or better not paid']}
                rows={[
                  [`Now, minimum ${minScore.toFixed(1)}`, ...ofCounts(payments.newScoring)],
                  ['First version, no minimum', ...ofCounts(payments.oldScoring)],
                  [`First version with a ${minScore.toFixed(1)} minimum`, ...ofCounts(payments.oldScoringWithTodaysMinimum)],
                ]}
              />
            </>
          ),
        },
        {
          id: 'first',
          title: 'Against version one',
          body: (
            <>
              <p>
                The first version of Clipchain used a different formula. The column for it is a reconstruction, not a run of the old code. The new scoring does not rank clips better than the old formula did. What it adds is reasons, a review step and no payment when a judge fails.
              </p>
              <Table
                caption="New scoring against the first version"
                head={['Measure', 'Now', 'First version (rebuilt)']}
                rows={[
                  ['Clips compared', newScoring.clips, oldScoring.clips],
                  ['Rank agreement (1 is perfect, 0 is none)', newScoring.spearman, oldScoring.spearman],
                  ['95% interval', interval(newScoring.interval95), interval(oldScoring.interval95)],
                  ['Same level as the person', percent(newScoring.exactAgreement), percent(oldScoring.exactAgreement)],
                  ['Within one level', percent(newScoring.withinOneClass), percent(oldScoring.withinOneClass)],
                  [`Rank agreement on the same ${sameClips.newScoring.clips} clips`, sameClips.newScoring.spearman, sameClips.oldScoring.spearman],
                ]}
              />
            </>
          ),
        },
        {
          id: 'examples',
          title: 'Easy clips',
          body: (
            <>
              <p>
                The judges are given example events for each level. {promptOverlap.clipsOverlapping} of the {counts.clips} test clips closely match one of them, so the judges were nearly told the answer. The other {promptOverlap.clipsNotOverlapping} are the fairer test, and too few to say much.
              </p>
              <Table
                caption="Clips that match an example against clips that do not"
                head={['Clips', 'Compared', 'Rank agreement', '95% interval', 'Same level', 'Within one']}
                rows={(
                  [
                    ['All', newScoring],
                    ['Match an example', promptOverlap.overlapping],
                    ['No match', promptOverlap.notOverlapping],
                  ] as const
                ).map(([name, c]) => [name, c.clips, c.spearman, interval(c.interval95), percent(c.exactAgreement), percent(c.withinOneClass)])}
              />
            </>
          ),
        },
        {
          id: 'categories',
          title: 'By category',
          body: (
            <>
              <p>About {Math.round(counts.clips / categories.length)} clips per category is too few to rank the categories with any confidence.</p>
              <Table
                caption="Results by category"
                head={['Category', 'Clips', 'Held', 'Average score', 'Rank agreement', 'Same level', 'Within one']}
                rows={categories.map((c) => [c.category, c.clips, c.sentToReview, c.averageScore, c.spearman, percent(c.exactAgreement), percent(c.withinOneClass)])}
              />
            </>
          ),
        },
        {
          id: 'repeats',
          title: 'Same clip twice',
          body: (
            <p>
              {repeats.clips} clips were scored up to {repeats.runsPerClip} times. The largest difference was {repeats.largestSpread} points and the average {repeats.averageSpread}.{' '}
              {repeats.changedPayment.length === 0 ? 'No clip changed between paid and not paid from one run to the next.' : `${repeats.changedPayment.length} clips changed between paid and not paid.`}
            </p>
          ),
        },
        {
          id: 'copies',
          title: 'Copies',
          body: (
            <>
              <p>
                {duplicates.copiesCaught} of {duplicates.copiesMade} altered copies were caught. A copy counts as caught at {percent(duplicates.threshold)} similarity. Between {duplicates.differentPairs.toLocaleString('en-US')} pairs of different clips there were {duplicates.falseMatches.length} false matches. Mirrored, rotated, re-filmed and sped-up copies were not tested.
              </p>
              <Table
                caption="Altered copies caught"
                head={['Change made to the clip', 'Caught', 'Lowest similarity']}
                rows={duplicates.byChange.map((d) => [d.change, `${d.caught} of ${d.made}`, percent(d.lowestSimilarity)])}
              />
            </>
          ),
        },
        {
          id: 'misses',
          title: 'Worst misses',
          body: (
            <ul className="s-misses">
              {worstMisses.map((m) => (
                <li key={m.id}>
                  <b>{m.title}.</b> The person said {levelName(m.label)}. The machine gave {m.score.toFixed(1)}, {levelName(m.scoreClass)}.{' '}
                  {m.models.map((x) => `${judge(x.provider)} saw "${x.eventType}" and chose ${levelName(x.frequencyClass)}.`).join(' ')}
                </li>
              ))}
            </ul>
          ),
        },
        {
          id: 'clips',
          title: 'Every clip',
          body: (
            <details>
              <summary>All {counts.clips} clips</summary>
              <Table
                caption="Every test clip"
                head={['Clip', 'What it shows', 'Person', 'Score', 'Judge 1', 'Judge 2']}
                rows={clips.map((c) => [
                  c.id,
                  c.title,
                  levelName(c.label),
                  c.score === null ? 'Held' : c.score.toFixed(1),
                  levelName(c.modelClasses.gemini ?? '') ?? 'No answer',
                  levelName(c.modelClasses.twelvelabs ?? '') ?? 'No answer',
                ])}
              />
            </details>
          ),
        },
        {
          id: 'limits',
          title: 'Limits',
          body: (
            <>
              <ul>
                <li>One person made the labels. Another person could disagree.</li>
                <li>The clips are public, so the judges may have seen some of them in training.</li>
                <li>Most clips match an example the judges are given.</li>
                <li>The clips were chosen to cover every level. Real uploads will be mostly common.</li>
                <li>&quot;Rare&quot; is a judgement about how often an event is filmed, not a measured frequency.</li>
              </ul>
              <p>
                Every clip, label and answer is in{' '}
                <a href={`${REPO_URL}/blob/main/eval/REPORT.md`} target="_blank" rel="noopener noreferrer">
                  the full report<span className="r-vh"> (opens in a new tab)</span>
                </a>
                , with sources and licences in{' '}
                <a href={`${REPO_URL}/blob/main/eval/manifest.csv`} target="_blank" rel="noopener noreferrer">
                  the clip list<span className="r-vh"> (opens in a new tab)</span>
                </a>
                .
              </p>
            </>
          ),
        },
      ]}
    />
  )
}
