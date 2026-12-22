// The accuracy charts. Plain HTML from the server: no script, one green for
// magnitude, violet and green for the two directions, and a shape as well as a
// colour wherever a mark means "miss". Each has a table beside or below it.
import type { CSSProperties } from 'react'
import { Table } from '@/site/Doc'

export interface TargetRow {
  name: string
  value: number
  shown: string
  target: number
  targetShown: string
  max: number
  maxShown: string
  pass: boolean
}

/** One meter per target, with the line it had to reach. */
export function Targets({ rows }: { rows: TargetRow[] }) {
  return (
    <figure className="c-fig">
      <ul className="c-meters">
        {rows.map((r) => (
          <li key={r.name}>
            <div className="c-meters__top">
              <span>{r.name}</span>
              <span className="c-verdict" data-pass={r.pass || undefined}>
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
                  {r.pass ? <path d="M2 7.5l3.2 3.2L12 3.8" /> : <path d="M3 3l8 8M11 3l-8 8" />}
                </svg>
                {r.pass ? 'Met' : 'Missed'}
              </span>
            </div>
            <div className="c-meter" title={`${r.name}: ${r.shown}. ${r.targetShown}.`}>
              <i style={{ width: `${(r.value / r.max) * 100}%` }} />
              <b style={{ left: `${(r.target / r.max) * 100}%` }} />
            </div>
            <div className="c-meters__foot r-data">
              <span>
                Result <strong>{r.shown}</strong>
              </span>
              <span>
                {r.targetShown} (bar runs 0 to {r.maxShown})
              </span>
            </div>
          </li>
        ))}
      </ul>
      <figcaption>The dashed mark is the target we set before testing.</figcaption>
      <details>
        <summary>Targets as a table</summary>
        <Table caption="The targets and results" head={['Measure', 'Target', 'Result', 'Verdict']} rows={rows.map((r) => [r.name, r.targetShown, r.shown, r.pass ? 'Met' : 'Missed'])} />
      </details>
    </figure>
  )
}

/** How often each pair of (person's level, machine's level) happened. */
export function Matrix({ levels, rows }: { levels: string[]; rows: { level: string; counts: number[]; held: number }[] }) {
  const max = Math.max(1, ...rows.flatMap((r) => r.counts))
  // Five steps, skipping the middle where neither text colour would be readable.
  const step = (n: number) => (n === 0 ? 0 : [16, 30, 66, 84, 100][Math.min(4, Math.ceil((n / max) * 5) - 1)])
  return (
    <figure className="c-fig">
      <figcaption>Rows are the person&apos;s label. Columns are the machine&apos;s level. Outlined squares are where they matched.</figcaption>
      <div className="s-table c-matrix" tabIndex={0} role="region" aria-label="The person's level against the machine's level">
        <table>
          <caption className="r-vh">The person&apos;s level against the machine&apos;s level, in clips</caption>
          <thead>
            <tr>
              <th scope="col">
                <span className="r-vh">Person said</span>
              </th>
              {levels.map((l) => (
                <th key={l} scope="col">
                  {l}
                </th>
              ))}
              <th scope="col">Held</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.level}>
                <th scope="row">{r.level}</th>
                {r.counts.map((n, j) => (
                  <td
                    key={j}
                    data-match={i === j || undefined}
                    data-dark={step(n) >= 60 || undefined}
                    style={{ '--fill': `${step(n)}%` } as CSSProperties}
                    title={`Person said ${r.level}, machine said ${levels[j]}: ${n}`}
                  >
                    {n}
                  </td>
                ))}
                <td className="c-matrix__held">{r.held}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  )
}

/** Scored clips by how many levels the machine landed below or above the person. */
export function Offsets({ bars }: { bars: { offset: number; label: string; count: number }[] }) {
  const max = Math.max(1, ...bars.map((b) => b.count))
  return (
    <figure className="c-fig">
      <ul className="c-legend">
        <li data-key="low">Machine lower</li>
        <li data-key="same">Same level</li>
        <li data-key="high">Machine higher</li>
      </ul>
      <div className="c-cols" role="img" aria-label={bars.map((b) => `${b.label}: ${b.count} clips`).join('. ')}>
        {bars.map((b) => (
          <div key={b.offset} data-key={b.offset < 0 ? 'low' : b.offset ? 'high' : 'same'} title={`${b.label}: ${b.count} clips`}>
            <span className="r-data">{b.count}</span>
            <i style={{ height: `${(b.count / max) * 180}px` }} />
            <em>{b.label}</em>
          </div>
        ))}
      </div>
      <details>
        <summary>This chart as a table</summary>
        <Table caption="Clips by how far the machine was from the person" head={['Difference', 'Clips']} rows={bars.map((b) => [b.label, b.count])} />
      </details>
    </figure>
  )
}

export interface Dot {
  id: string
  level: number
  score: number
  miss: boolean
  note: string
}

/** Every scored clip: the person's label across, the score up, the bounty line at 6. */
export function Strip({ levels, dots, line, lineShown }: { levels: string[]; dots: Dot[]; line: number; lineShown: string }) {
  const seen = new Map<string, number>()
  return (
    <figure className="c-fig">
      <ul className="c-legend">
        <li data-key="ok">Paid or not, as the person would expect, or an Uncommon clip</li>
        <li data-key="miss">A Common clip that would be paid, or a Rare or better one that would not</li>
      </ul>
      <div
        className="c-strip"
        role="img"
        aria-label={`Scores by the person's label, with the bounty line at ${lineShown}. The table of every clip further down has the same data.`}
      >
        <div className="c-strip__y r-data" aria-hidden>
          {[0, 2, 4, 6, 8, 10].map((v) => (
            <span key={v} style={{ bottom: `${v * 10}%` }}>
              {v}
            </span>
          ))}
        </div>
        <div className="c-strip__plot">
          {[0, 2, 4, 8, 10].map((v) => (
            <i key={v} className="c-strip__grid" style={{ bottom: `${v * 10}%` }} />
          ))}
          <i className="c-strip__line" style={{ bottom: `${line * 10}%` }}>
            <span className="r-data">Bounty from {lineShown}</span>
          </i>
          {dots.map((d) => {
            // Clips with near-equal scores sit side by side.
            const key = `${d.level}:${Math.round(d.score * 3)}`
            const n = seen.get(key) ?? 0
            seen.set(key, n + 1)
            const nudge = n === 0 ? 0 : Math.ceil(n / 2) * (n % 2 ? 1 : -1)
            return (
              <b
                key={d.id}
                data-miss={d.miss || undefined}
                title={d.note}
                style={{ left: `calc(${((d.level + 0.5) / levels.length) * 100}% + ${nudge} * var(--nudge))`, bottom: `${d.score * 10}%` }}
              />
            )
          })}
        </div>
        <div className="c-strip__x" aria-hidden>
          {levels.map((l) => (
            <span key={l}>{l === 'Once in a lifetime' ? 'Once' : l}</span>
          ))}
        </div>
      </div>
      <figcaption>Each mark is one clip. Across: what the person called it. Up: the score out of 10.</figcaption>
    </figure>
  )
}
