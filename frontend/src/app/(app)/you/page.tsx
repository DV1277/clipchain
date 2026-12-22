import type { Metadata } from 'next'
import { You } from './You'

export const metadata: Metadata = { title: 'You · Clipchain', robots: { index: false } }

export default function YouPage() {
  return <You />
}
