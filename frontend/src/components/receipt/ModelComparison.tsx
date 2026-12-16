import { ModelReading, Receipt } from '@/lib/api'
import { className, percent, providerName } from '@/lib/text'
import { SectionTitle } from '@/components/ui'

const AGREEMENT: Record<Receipt['agreement'], { label: string; text: string; tone: string }> = {
  exact: { label: 'They agreed', text: 'Both models gave the same rarity rating.', tone: 'text-lime' },
  adjacent: { label: 'They nearly agreed', text: 'Their rarity ratings are one step apart.', tone: 'text-lime' },
  conflict: { label: 'They disagreed', text: 'Their ratings are too far apart to score automatically.', tone: 'text-warn' },
  single: { label: 'Only one answered', text: 'There is no second opinion on this clip.', tone: 'text-warn' },
}

const AUTHENTICITY: Record<string, string> = {
  original: 'Looks original',
  screen_recording: 'Looks like a recording of a screen',
  edited_or_synthetic: 'Looks edited or generated',
}

const ROWS: { label: string; value: (m: ModelReading) => string }[] = [
  { label: 'What it saw', value: (m) => m.eventType },
  { label: 'How rare it thinks that is', value: (m) => className(m.frequencyClass) },
  { label: 'How sure it was', value: (m) => percent(m.confidence) },
  { label: 'Category', value: (m) => m.category },
  { label: 'Real footage?', value: (m) => AUTHENTICITY[m.authenticity] ?? m.authenticity },
]

export default function ModelComparison({ receipt }: { receipt: Receipt }) {
  const { models, agreement } = receipt
  if (!models.length) return null
  const verdict = AGREEMENT[agreement]

  return (
    <div className="flex flex-col gap-4">
      <SectionTitle>What each model saw</SectionTitle>
      <p className="leading-relaxed text-soft">
        <strong className={verdict.tone}>{verdict.label}.</strong> {verdict.text}
      </p>

      <table className="w-full table-fixed border-collapse text-left">
        <thead>
          <tr>
            {models.map((m) => (
              <th key={m.provider} scope="col" className="pb-2 pr-3 align-bottom font-display text-sm font-bold text-cyan">
                {providerName(m.provider)}
              </th>
            ))}
          </tr>
        </thead>
        {ROWS.map((row) => (
          <tbody key={row.label} className="border-t border-white/15">
            <tr>
              <th scope="rowgroup" colSpan={models.length} className="pt-2.5 text-sm font-normal text-mute">
                {row.label}
              </th>
            </tr>
            <tr>
              {models.map((m) => (
                <td key={m.provider} className="break-words pb-2.5 pr-3 align-top font-medium text-white">
                  {row.value(m)}
                </td>
              ))}
            </tr>
          </tbody>
        ))}
      </table>

      <div className="grid gap-4 sm:grid-cols-2">
        {models.map((m) => (
            <div key={m.provider} className="rounded-xl border border-white/15 bg-white/[0.03] p-4">
              <h3 className="mb-2 font-semibold text-white">{providerName(m.provider)} in its own words</h3>
              <p className="leading-relaxed text-soft">{m.description}</p>
              {m.evidence?.length > 0 && (
                <>
                  <p className="mb-1 mt-3 text-sm text-mute">Evidence it pointed to</p>
                  <ul className="list-disc space-y-1 pl-5 leading-relaxed text-soft marker:text-cyan">
                    {m.evidence.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
        ))}
      </div>
    </div>
  )
}
