import type { Metadata } from 'next'
import Lab from './Lab'

export const metadata: Metadata = {
  title: 'Lab | Clipchain',
  description: 'Every Proof of Rare part in every state.',
  robots: { index: false, follow: false },
}

export default function LabPage() {
  return <Lab />
}
