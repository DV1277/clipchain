'use client'
import { ReactNode } from 'react'
import { ApiConfig, Claim, Clip } from '@/lib/api'
import { Panel, SectionTitle, StepHeader } from '@/components/ui'
import CopyLink from '@/components/CopyLink'
import { formatSol } from '@/lib/text'
import ScoreCard from './ScoreCard'
import ModelComparison from './ModelComparison'
import ClaimPanel from './ClaimPanel'
import FeedbackForm from './FeedbackForm'
import Outcome, { outcomeTitle } from './Outcome'

/** The payout sum, shown only when today's settings still produce the amount on this clip. */
function payoutMaths(clip: Clip, config: ApiConfig | null): string | null {
  if (!config || clip.score === null || !clip.payout?.eligible) return null
  const raw = clip.score * clip.score * config.coefficientSol
  const paid = Math.min(raw, config.maxPayoutSol)
  if (Math.abs(paid - clip.payout.sol) > 1e-6) return null
  const sum = `${clip.score.toFixed(1)} × ${clip.score.toFixed(1)} × ${config.coefficientSol} = ${formatSol(raw)} SOL`
  return raw > config.maxPayoutSol ? `${sum}, limited to ${formatSol(config.maxPayoutSol)} SOL` : sum
}

/**
 * One finished clip, for the last wizard step and for the shareable receipt.
 * Both show the same facts, so a shared link never says something different.
 */
export default function ClipResult({
  clip,
  config,
  step,
  submittedBy,
  onClaim,
  onStale,
  footer,
}: {
  clip: Clip
  config: ApiConfig | null
  step?: number
  submittedBy?: string | null
  onClaim: (claim: Claim) => void
  onStale: () => void
  footer: ReactNode
}) {
  const { receipt, payout } = clip
  const scored = clip.status === 'scored' && clip.score !== null
  // The server adds the human decision as the last step. Earlier steps can still
  // say "not final", so the two are shown apart.
  const humanStep = receipt?.review ? receipt.steps.find((s) => s.label === 'Human review') : undefined
  const modelSteps = receipt?.steps.filter((s) => s !== humanStep) ?? []
  const maths = payoutMaths(clip, config)
  const minScore = config?.minScore ?? null

  return (
    <div className="flex flex-col gap-5">
      <Panel>
        <StepHeader title={scored ? 'Rarity score' : outcomeTitle(clip)} step={step} />
        {clip.title && (
          <p className="-mt-3 text-soft">
            <span className="wrap-break-word text-lg font-medium text-white">{clip.title}</span>
            <br />
            {[clip.category, clip.location, new Date(clip.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' })]
              .filter(Boolean)
              .join(', ')}
          </p>
        )}
        {receipt?.review && (
          <p className="self-start rounded-sm border border-cyan/40 bg-cyan/10 px-3 py-1.5 font-medium text-cyan">
            Reviewed by a person on{' '}
            {new Date(receipt.review.reviewedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}
          </p>
        )}
        {scored ? <ScoreCard clip={clip} minScore={minScore} celebrate={!!step} /> : <Outcome clip={clip} />}
      </Panel>

      {scored && (
        <Panel className={payout?.eligible ? 'border-lime/40!' : ''}>
          <div>
            <SectionTitle>Bounty</SectionTitle>
            <p className={`mt-3 font-display text-3xl font-bold ${payout?.eligible ? 'text-lime' : 'text-soft'}`}>
              {payout?.eligible ? `${formatSol(payout.sol)} SOL` : 'No payout'}
            </p>
            {payout?.reason && <p className="mt-2 leading-relaxed text-soft">{payout.reason}</p>}
            {maths && <p className="mt-1 leading-relaxed text-soft">Score × score × rate: {maths}.</p>}
            {payout?.eligible && <p className="mt-1 text-soft">This is devnet SOL, test money with no cash value.</p>}
          </div>
          <ClaimPanel clip={clip} submittedBy={submittedBy} onClaim={onClaim} onStale={onStale} />
        </Panel>
      )}

      {receipt && (
        <Panel>
          {receipt.review && (
            <p className="text-soft">This is what the AI models said before a person made the final decision.</p>
          )}
          <ModelComparison receipt={receipt} />
        </Panel>
      )}

      {receipt?.baseline && (
        <Panel>
          <div className="flex flex-col gap-4">
            <SectionTitle>What it was measured against</SectionTitle>
            <p className="text-soft">
              Both models judge rarity against the same examples for each category. This clip counts as{' '}
              <strong className="text-white">{receipt.category}</strong>. The examples are our judgement of how often
              such things are filmed, not a measured statistic.
            </p>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/15 p-4">
                <dt className="text-sm text-mute">Common in this category</dt>
                <dd className="mt-1 text-white">{receipt.baseline.commonExample}</dd>
              </div>
              <div className="rounded-xl border border-white/15 p-4">
                <dt className="text-sm text-mute">Rare in this category</dt>
                <dd className="mt-1 text-white">{receipt.baseline.rareExample}</dd>
              </div>
            </dl>
            {receipt.baseline.note && <p className="leading-relaxed text-soft">{receipt.baseline.note}</p>}
          </div>
        </Panel>
      )}

      {receipt && receipt.steps.length > 0 && (
        <Panel>
          <div className="flex flex-col gap-4">
            <SectionTitle>{receipt.review ? 'Before review: what the models worked out' : scored ? 'The maths, step by step' : 'The steps, in order'}</SectionTitle>
            <ol className="flex flex-col">
              {modelSteps.map((s, i) => (
                <li key={i} className="flex gap-3 border-t border-white/15 py-3 first:border-t-0">
                  <span className="w-5 shrink-0 font-mono text-mute">{i + 1}</span>
                  <span className="min-w-0 flex-1 leading-relaxed">
                    <span className="block font-semibold text-white">{s.label}</span>
                    <span className="wrap-break-word text-soft">{s.value}</span>
                  </span>
                </li>
              ))}
            </ol>
            {humanStep && (
              <div className="rounded-xl border border-cyan/40 bg-cyan/10 p-4 leading-relaxed">
                <p className="font-semibold text-white">Final decision, by a person</p>
                <p className="wrap-break-word text-soft">{humanStep.value}</p>
              </div>
            )}
          </div>
        </Panel>
      )}

      <Panel>
        <FeedbackForm clipId={clip.id} scored={scored} />
      </Panel>

      <Panel>
        <div className="flex flex-col gap-3">
          <CopyLink clipId={clip.id} />
          {footer}
        </div>
        <p className="text-sm leading-relaxed text-mute">
          Anyone with the link can read this receipt. It never shows the video.{' '}
          {receipt?.review ? 'Scores are opinions' : 'Scores are the opinion of two AI models'} and can be wrong.
        </p>
        <details>
          <summary className="min-h-11 cursor-pointer py-2.5 font-medium text-white">Technical details</summary>
          <dl className="grid gap-x-6 gap-y-2 text-sm text-soft sm:grid-cols-[auto_1fr] [&_dd]:break-all [&_dd]:font-mono [&_dt]:text-mute">
            <dt>Clip id</dt>
            <dd>{clip.id}</dd>
            {clip.durationSeconds !== null && (
              <>
                <dt>Length</dt>
                <dd>{clip.durationSeconds} s</dd>
              </>
            )}
            {clip.sha256 && (
              <>
                <dt>File fingerprint (SHA-256)</dt>
                <dd>{clip.sha256}</dd>
              </>
            )}
            {receipt && (
              <>
                <dt>Scoring version</dt>
                <dd>{receipt.scoringVersion}</dd>
                <dt>Models</dt>
                <dd>{receipt.models.map((m) => m.model).join(', ')}</dd>
              </>
            )}
            {clip.claim?.signature && (
              <>
                <dt>Transaction</dt>
                <dd>{clip.claim.signature}</dd>
              </>
            )}
          </dl>
        </details>
      </Panel>
    </div>
  )
}
