import type { Metadata } from 'next'
import '@/admin/admin.css'

// The title says nothing: who is looking is only known in the browser.
export const metadata: Metadata = {
  title: 'Clipchain',
  description: null,
  robots: { index: false, follow: false },
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children
}
