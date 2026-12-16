'use client'
import { useEffect, useState } from 'react'
import { animate, useReducedMotion } from 'framer-motion'
import { Clip } from '@/lib/api'
import { CLASSES, classOf, explainScore, scoreColor } from '@/lib/text'

function useCountUp(target: number, enabled: boolean) {
  const still = useReducedMotion()
  const run = enabled && !still
  const [value, setValue] = useState(run ? 0 : target)
  useEffect(() => {
    if (!run) return setValue(target)
    const controls = animate(0, target, { duration: 1.2, ease: 'easeOut', onUpdate: setValue })
    return () => controls.stop()
  }, [target, run])
  return value
}

/** The ten-second answer: the number, what it means, and who decided it. */
export default function ScoreCard({ clip, minScore, celebrate }: { clip: Clip; minScore: number | null; celebrate: boolean }) {
  const score = clip.score ?? 0
  const shown = useCountUp(score, celebrate)
  const current = classOf(score)
  const color = scoreColor(score)

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
        <p className={`flex items-end gap-2 font-display ${celebrate ? 'score-reveal' : ''}`}>
          <span className="sr-only">Score {score.toFixed(1)} out of 10</span>
          <span
            aria-hidden
            className={`text-[clamp(4rem,18vw,6rem)] font-black leading-none tabular-nums ${score >= 8.5 ? 'gold-shimmer' : ''}`}
            style={{ color, textShadow: `0 0 40px ${color}55` }}
          >
            {shown.toFixed(1)}
          </span>
          <span aria-hidden className="mb-1.5 text-2xl font-bold text-mute">
            /10
          </span>
        </p>
        <p className="mb-2 font-display text-xl font-bold uppercase" style={{ color }}>
          {current.name}
        </p>
      </div>

      <p className="text-lg leading-relaxed text-white">{explainScore(clip)}</p>

      <div>
        <div className="relative h-3 rounded-full bg-white/10">
          <div className="h-full rounded-full" style={{ width: `${score * 10}%`, background: color }} />
          {CLASSES.slice(1).map((c) => (
            <span key={c.id} className="absolute top-0 h-full w-0.5 bg-ink" style={{ left: `${c.from * 10}%` }} />
          ))}
          {minScore !== null && (
            <span className="absolute -bottom-1 -top-1 w-0.5 bg-white" style={{ left: `${minScore * 10}%` }} />
          )}
        </div>
        {minScore !== null && (
          <p className="mt-2.5 text-sm text-soft">
            The white line marks {minScore.toFixed(1)}, the lowest score that earns a bounty.
          </p>
        )}
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
          {CLASSES.map((c) => (
            <li
              key={c.id}
              aria-current={c.id === current.id || undefined}
              className={c.id === current.id ? 'font-semibold text-white underline decoration-2 underline-offset-4' : 'text-mute'}
            >
              {c.name} {c.from}
              {c.id === 'once_in_a_lifetime' ? ' and up' : ` to ${c.to}`}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
