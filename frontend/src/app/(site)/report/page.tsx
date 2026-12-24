import type { Metadata } from 'next'
import { Suspense } from 'react'
import { ChildHelp } from '@/report/ChildHelp'
import { Lookup } from '@/report/Lookup'
import { PrefilledForm } from '@/report/PrefilledForm'
import { ReportForm } from '@/report/ReportForm'
import '@/report/report.css'

export const metadata: Metadata = {
  title: 'Report a clip | Clipchain',
  description: 'Report a clip on Clipchain. No account needed. A person reviews intimate-image and child-safety reports within 48 hours.',
}

export default function ReportPage() {
  return (
    <main id="content" className="s-doc rep">
      <header className="s-doc__head">
        <h1 className="r-big">Report a clip</h1>
        <p className="s-doc__lead">Tell us about a clip that shouldn’t be here. You don’t need an account.</p>
      </header>
      <div className="rep__grid">
        <Suspense fallback={<ReportForm />}>
          <PrefilledForm />
        </Suspense>
        <aside className="rep__next" aria-labelledby="next-h">
          <h2 id="next-h">What happens next</h2>
          <dl>
            <dt>Intimate images and child safety</dt>
            <dd>A person reviews intimate-image and child-safety reports within 48 hours. A clip your link matches is hidden at once, from Watch and from its result page. The one exception: an intimate-image report about a clip a person has already checked for that reason and kept.</dd>
          </dl>
          <dl>
            <dt>Everything else</dt>
            <dd>A person reviews it within 7 days.</dd>
          </dl>
          <p>You get a ticket number to see what was decided.</p>
          <ChildHelp />
          <Lookup />
        </aside>
      </div>
    </main>
  )
}
