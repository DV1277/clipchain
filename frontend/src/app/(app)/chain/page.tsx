import type { Metadata } from 'next'
import { ChainView } from './ChainView'

export const metadata: Metadata = { title: 'Your chain · Clipchain', robots: { index: false } }

export default function ChainPage() {
  return <ChainView />
}
