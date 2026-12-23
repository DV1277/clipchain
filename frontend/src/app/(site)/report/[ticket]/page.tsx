import type { Metadata } from 'next'
import { TicketStatus } from '@/report/TicketStatus'
import '@/report/report.css'

export const metadata: Metadata = {
  title: 'Your report | Clipchain',
  description: 'Where a report stands.',
  robots: { index: false, follow: false },
}

export default async function TicketPage({ params }: { params: Promise<{ ticket: string }> }) {
  const { ticket } = await params
  return (
    <main id="content" className="s-doc rep">
      <header className="s-doc__head">
        <h1 className="r-big">Your report</h1>
      </header>
      <TicketStatus key={ticket} ticket={ticket.toUpperCase().slice(0, 40)} />
    </main>
  )
}
