import type { ModelReading, Receipt } from '@shared/api.ts'
import { AUTHENTICITY, levelOf, PROVIDERS, range } from './words'

const ROWS: { label: string; value: (m: ModelReading) => string }[] = [
  { label: 'Level', value: (m) => `${levelOf(m.frequencyClass).label} (${range(m.frequencyClass)})` },
  { label: 'Sure', value: (m) => `${Math.round(m.confidence * 100)}%` },
  { label: 'Footage', value: (m) => AUTHENTICITY[m.authenticity] ?? m.authenticity },
  { label: 'Event', value: (m) => m.eventType },
  { label: 'Category', value: (m) => m.category },
]
// The rows where a disagreement matters to the decision.
const COMPARED = ['Level', 'Footage']

/** Both judges side by side, so a disagreement is seen at a glance. */
export function Judges({ receipt }: { receipt: Receipt | null }) {
  if (!receipt || !receipt.models.length) return <p className="adm-quiet">There are no judge answers for this clip.</p>
  const judges = PROVIDERS.map((p) => ({ ...p, answer: receipt.models.find((m) => m.provider === p.id) }))
  return (
    <>
      <table className="adm-judges">
        <caption className="adm-vh">What each judge said</caption>
        <thead>
          <tr>
            <td />
            {judges.map((j) => (
              <th key={j.id} scope="col">
                {j.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map((row) => {
            const values = judges.map((j) => (j.answer ? row.value(j.answer) : 'No answer'))
            const differ = COMPARED.includes(row.label) && judges.every((j) => j.answer) && values[0] !== values[1]
            return (
              <tr key={row.label} data-differ={differ || undefined}>
                <th scope="row">
                  {row.label}
                  {differ && <span className="adm-differ">differs</span>}
                </th>
                {values.map((v, i) => (
                  <td key={i}>{v}</td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
      {judges.map(
        (j) =>
          j.answer && (
            <section key={j.id} className="adm-answer">
              <h3>
                {j.name} <span>{j.answer.model}</span>
              </h3>
              <p>{j.answer.description}</p>
              {j.answer.evidence.length > 0 && (
                <ul>
                  {j.answer.evidence.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              )}
            </section>
          ),
      )}
      {receipt.steps.length > 0 && (
        <details className="adm-steps">
          <summary>How the score was worked out</summary>
          <dl>
            {receipt.steps.map((s, i) => (
              <div key={i}>
                <dt>{s.label}</dt>
                <dd>{s.value}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </>
  )
}
