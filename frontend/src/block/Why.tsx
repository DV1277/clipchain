'use client'
// Why the clip got what it got. Closed by default, and calm: no effects here.
// The judges are numbered; their model names are only in technical details.
import { CaretDown } from '@phosphor-icons/react'
import type { ModelReading, Receipt } from '@shared/api.ts'
import type { FlowClip } from '@shared/flow.ts'
import { CLASSES } from '@shared/rarity.ts'
import { formatClock } from '@/lib/text'
import { anonymise, judgeNumber } from './copy'

const levelName = (id: string) => CLASSES.find((c) => c.id === id)?.label.toLowerCase() ?? id

const AUTHENTICITY: Record<string, string> = {
  original: 'Looks like original footage',
  screen_recording: 'Looks filmed off a screen',
  edited_or_synthetic: 'Looks edited or computer-made',
}

const PROVIDER: Record<string, string> = { gemini: 'Google Gemini', twelvelabs: 'TwelveLabs' }

export function judgesSaid({ models, agreement, review }: Receipt) {
  if (review) return 'A person watched this clip and made the call.'
  const [a, b] = models
  if (!a) return 'Neither judge answered.'
  if (!b || agreement === 'single') return `Only one judge answered. It called it ${levelName(a.frequencyClass)}. A score needs both.`
  const [first, second] = [levelName(a.frequencyClass), levelName(b.frequencyClass)]
  const start = 'Two judges watched this separately.'
  if (first === second) return `${start} Both called it ${first}.`
  return `${start} One called it ${first}, the other ${second}. ${agreement === 'conflict' ? 'Too far apart to score.' : 'Close enough to score.'}`
}

function Judge({ model, number }: { model: ModelReading; number: number }) {
  return (
    <div className="why__judge">
      <h3>Judge {number}</h3>
      <p className="why__saw">
        {model.eventType}. <b>{levelName(model.frequencyClass)}</b>
      </p>
      <p>{model.description}</p>
      {model.evidence.length > 0 && (
        <ul>
          {model.evidence.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <p className="why__quiet">{AUTHENTICITY[model.authenticity] ?? model.authenticity}</p>
    </div>
  )
}

export function Why({ clip }: { clip: FlowClip }) {
  const receipt = clip.receipt
  if (!receipt) return null
  return (
    <details className="why">
      <summary>
        <h2>{clip.score === null ? 'What the judges saw' : 'Why this score'}</h2>
        <CaretDown size={20} weight="bold" aria-hidden />
      </summary>
      <div className="why__body">
        <p className="why__lead">{judgesSaid(receipt)}</p>

        <div className="why__judges">
          {receipt.models.map((m) => (
            <Judge key={m.provider} model={m} number={judgeNumber(receipt, m.provider)} />
          ))}
        </div>

        {receipt.steps.length > 0 && (
          <>
            <h3>The maths</h3>
            <ol className="why__maths">
              {receipt.steps.map((s, i) => (
                <li key={i}>
                  <b>{anonymise(s.label, receipt)}</b>
                  <span>{anonymise(String(s.value), receipt)}</span>
                </li>
              ))}
            </ol>
          </>
        )}

        {receipt.baseline && (
          <p className="why__quiet">
            Measured against our own examples for {receipt.baseline.category.toLowerCase()}. Common: {receipt.baseline.commonExample}. Rare:{' '}
            {receipt.baseline.rareExample}. They are judgement calls, not statistics.
          </p>
        )}
        <p className="why__quiet">Scores are opinions and can be wrong.</p>

        <details className="why__tech">
          <summary>Technical details</summary>
          <dl className="r-data">
            <dt>Clip id</dt>
            <dd>{clip.id}</dd>
            {clip.sha256 && (
              <>
                <dt>File fingerprint (SHA-256)</dt>
                <dd>{clip.sha256}</dd>
              </>
            )}
            {clip.durationSeconds !== null && (
              <>
                <dt>Length</dt>
                <dd>{clip.durationSeconds} s</dd>
              </>
            )}
            {clip.trim && (
              <>
                <dt>Part scored</dt>
                <dd>
                  {formatClock(clip.trim.start)} to {formatClock(clip.trim.end)}
                </dd>
              </>
            )}
            <dt>Scoring version</dt>
            <dd>{receipt.scoringVersion}</dd>
            {receipt.models.map((m) => (
              <div key={m.provider} style={{ display: 'contents' }}>
                <dt>Judge {judgeNumber(receipt, m.provider)}</dt>
                <dd>
                  {PROVIDER[m.provider] ?? m.provider}, {m.model}, {Math.round(m.confidence * 100)}% sure
                </dd>
              </div>
            ))}
            <dt>Network</dt>
            <dd>Solana devnet</dd>
            {clip.claim?.signature && (
              <>
                <dt>Transaction</dt>
                <dd>{clip.claim.signature}</dd>
              </>
            )}
          </dl>
        </details>
      </div>
    </details>
  )
}
