// The frame every reading page shares: a title, a plain lead, a contents list
// and the sections.
import type { ReactNode } from 'react'

export interface Section {
  id: string
  title: string
  body: ReactNode
}

export function Doc({ title, lead, note, sections, after }: { title: string; lead: ReactNode; note?: ReactNode; sections: Section[]; after?: ReactNode }) {
  return (
    <main id="content" className="s-doc">
      <header className="s-doc__head">
        <h1 className="r-big">{title}</h1>
        <p className="s-doc__lead">{lead}</p>
        {note && <p className="s-doc__note">{note}</p>}
      </header>
      <div className="s-doc__grid">
        <nav className="s-toc" aria-label="On this page">
          <ul>
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`}>{s.title}</a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="s-doc__body">
          {sections.map((s) => (
            <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`}>
              <h2 id={`${s.id}-h`} className="r-big">
                {s.title}
              </h2>
              {s.body}
            </section>
          ))}
          {after}
        </div>
      </div>
    </main>
  )
}

/** A table that scrolls on its own on a narrow screen, by keyboard too. */
export function Table({ caption, head, rows }: { caption: string; head: ReactNode[]; rows: ReactNode[][] }) {
  return (
    <div className="s-table" tabIndex={0} role="region" aria-label={caption}>
      <table>
        <caption className="r-vh">{caption}</caption>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) =>
                j === 0 ? (
                  <th key={j} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={j}>{cell}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
