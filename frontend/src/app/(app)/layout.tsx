// The app: /score and the block pages. No wallet code is loaded here.
import type { Viewport } from 'next'
import '@/ui/rare.css'
import '@/block/app.css'
import '@/block/verdict.css'
import { AppShell } from '@/block/AppShell'

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#030305' }

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>
}
