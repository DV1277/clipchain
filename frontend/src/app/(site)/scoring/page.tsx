import type { Metadata } from 'next'
import Link from 'next/link'
import { CATEGORIES, EXAMPLES } from '@shared/rarity'
import { Doc, Table } from '@/site/Doc'
import { bounty, DAILY_CAP_SOL, LEVELS, MAX_CLIP_SECONDS, REPO_URL, RETENTION_DAYS, RULES, score, short } from '@/site/rules'

export const metadata: Metadata = {
  title: 'How scoring works | Clipchain',
  description: 'Two judges watch your clip separately and estimate how often something like it is filmed. What happens when they disagree, and why a score can be wrong.',
}

const min = RULES.minScoreX10

export default function ScoringPage() {
  return (
    <Doc
      title="Scoring"
      lead="The score is an opinion. Two judges watch your clip and each estimates how often something like it gets filmed. Nobody has measured how often these things really happen."
      note={
        <>
          We tested it against a person and it missed most of our targets. Read <Link href="/accuracy">how often it is right</Link>.
        </>
      }
      sections={[
        {
          id: 'watch',
          title: 'Two judges watch',
          body: (
            <>
              <p>
                Both judges get the same small copy of your clip: MP4, at most 720 lines on the short side and {MAX_CLIP_SECONDS} seconds, with the location and device data removed. They never see your title, location, category or file name.
              </p>
              <p>Neither judge sees the other&apos;s answer. Each one returns:</p>
              <ul>
                <li>what it can see or hear that supports its answer</li>
                <li>what the event is, and which category it belongs to</li>
                <li>one of the five levels below</li>
                <li>how sure it is, from 0 to 100%</li>
                <li>whether it looks like original footage, a recording of a screen, or edited or computer-made video</li>
              </ul>
              <p>An answer with a missing or invalid part is thrown away. We never fill the gap with a default.</p>
            </>
          ),
        },
        {
          id: 'levels',
          title: 'The five levels',
          body: (
            <>
              <Table
                caption="The five levels and their score ranges"
                head={['Level', 'Score', 'What it means']}
                rows={LEVELS.map((l) => [l.label, `${score(l.low)} to ${score(l.high)}`, l.meaning])}
              />
              <p>The judges are also given an example of each level in six categories. These examples are our own editorial choices about how often something is filmed.</p>
              <details>
                <summary>The examples the judges see</summary>
                {CATEGORIES.map((category) => (
                  <div key={category}>
                    <h3>{category}</h3>
                    <dl>
                      {LEVELS.map((l) => (
                        <div key={l.id}>
                          <dt>{l.label}</dt>
                          <dd>{EXAMPLES[category][l.id]}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
              </details>
              <p>The category only picks which examples your result shows. It never changes the score.</p>
            </>
          ),
        },
        {
          id: 'agreement',
          title: 'When they agree',
          body: (
            <Table
              caption="What happens for each pair of answers"
              head={['The two answers', 'What happens']}
              rows={[
                ['Same level', 'Scored.'],
                ['One level apart', 'Scored, leaning towards the lower level.'],
                ['Two or more levels apart', 'No score yet. A person checks it.'],
                ['Only one judge answered, even after retries', 'No score yet. A person can check it, or you can submit the same file again.'],
                ['Either judge doubts it is original footage', 'No score yet. A person checks it.'],
                ['Neither judge answered', 'No score. This is not a low score.'],
              ]}
            />
          ),
        },
        {
          id: 'held',
          title: 'Held for review',
          body: (
            <>
              <p>A held clip is never paid automatically. A person watches it and either approves it with a score or rejects it with a reason. The result then says that a person decided.</p>
              <p>Videos are deleted after {RETENTION_DAYS} days, so a held clip has to be checked before then.</p>
            </>
          ),
        },
        {
          id: 'maths',
          title: 'The number',
          body: (
            <>
              <p>Each level has a fixed score range. A clip starts in the middle of its range and moves:</p>
              <ul>
                <li>up or down by the difference between how sure the judge is and 75%</li>
                <li>up 10 points with three or more pieces of evidence, down 10 with fewer than two</li>
              </ul>
              <p>The position is kept between 10% and 90% of the range and rounded down. For Common clips the direction flips, because being surer that something is ordinary should lower the score.</p>
              <p>
                <b>Same level.</b> The two confidence figures are averaged and the shorter evidence list counts. Say both judges answer Rare, 90% and 80% sure, with 4 and 3 pieces of evidence. That is 50, plus 10 for confidence (85% against 75%), plus 10 for evidence, so 70% of the way from 7.0 to 8.4: <b>7.9</b>.
              </p>
              <p>
                <b>One level apart.</b> Each answer is scored alone and the lower one counts twice. If one comes out at 5.8 and the other at 7.9, the score is (2 × 5.8 + 7.9) / 3, rounded down: <b>6.5</b>.
              </p>
              <p>The same two answers always give the same score. The judges may not give the same answers twice.</p>
            </>
          ),
        },
        {
          id: 'bounty',
          title: 'The bounty',
          body: (
            <>
              <p>
                A clip that scores {score(min)} or more can claim a bounty of score × score × 0.001 test SOL, at most {short(bounty(100))} a clip. Across everyone, the site pays at most {DAILY_CAP_SOL} test SOL a day. Test SOL is Solana&apos;s devnet currency and has no cash value.
              </p>
              <Table
                caption="Bounty by score"
                head={['Score', 'Bounty in test SOL']}
                rows={[[`Below ${score(min)}`, '0'], ...[min, 70, 80, 90, 100].map((x) => [score(x), String(bounty(x))])]}
              />
              <p>The maths reaches 9.9 at most. Only a person reviewing a clip can give 10.0.</p>
            </>
          ),
        },
        {
          id: 'copies',
          title: 'Copies',
          body: (
            <p>
              The same file is caught by its hash. Edited copies are caught by comparing four frames a second: an 85% match or more counts as a duplicate. Each clip can be paid once, and the program on Solana refuses a second payment for the same file hash. Mirrored, rotated, sped-up or re-filmed copies have not been tested and may get through.
            </p>
          ),
        },
        {
          id: 'wrong',
          title: 'Why it misses',
          body: (
            <ul>
              <li>&quot;Rare&quot; is a judge&apos;s guess about how often an event is filmed. It is not a measured frequency.</li>
              <li>The two judges can be wrong together, and can read the same trick the same way.</li>
              <li>They cannot reliably spot staged or computer-made footage.</li>
              <li>Famous clips may have been in their training data.</li>
              <li>Nobody can prove who filmed a clip. The first account or wallet to submit a file wins.</li>
              <li>Run the same clip twice and the judges may answer differently.</li>
            </ul>
          ),
        },
        {
          id: 'technical',
          title: 'Technical details',
          body: (
            <>
              <p>
                This is scoring version 2.0. Judge 1 is Google&apos;s <code>gemini-3.5-flash-lite</code>; if it fails or is overloaded, <code>gemini-3.1-flash-lite</code> is asked instead, and your result names whichever answered. Judge 2 is TwelveLabs <code>pegasus1.6</code>. Text or speech inside a video is treated as part of the video, never as an instruction.
              </p>
              <p>
                The code is public:{' '}
                <a href={`${REPO_URL}/tree/main/backend/src/scoring`} target="_blank" rel="noopener noreferrer">
                  the scoring folder<span className="r-vh"> (opens in a new tab)</span>
                </a>
                .
              </p>
            </>
          ),
        },
      ]}
      after={
        <p>
          <Link href="/score" className="r-btn r-btn--main">
            <span className="r-btn__face">Drop a clip</span>
          </Link>
        </p>
      }
    />
  )
}
