// What shows when a page was never saved and there is no signal. The service
// worker keeps a copy from the day the app was first opened.
import type { Metadata } from 'next'
import { OfflineActions } from '@/pwa/OfflineActions'
import '@/ui/rare.css'
import '@/pwa/pwa.css'

export const metadata: Metadata = { title: 'No signal | Clipchain', robots: { index: false } }

export default function OfflinePage() {
  return (
    <main className="r-root offline">
      <h1 className="r-big">No signal</h1>
      <p>This page isn’t saved on your device. Your chain and the clips you’ve opened still are.</p>
      <OfflineActions />
    </main>
  )
}
