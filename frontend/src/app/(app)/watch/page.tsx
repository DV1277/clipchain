import type { Metadata } from 'next'
import { Watch } from '@/watch/WatchFeed'
import '@/watch/watch.css'

export const metadata: Metadata = {
  title: 'Watch | Clipchain',
  description: 'Real clips from real people. Call them rare or seen it, then see what the machine scored.',
}

export default function WatchPage() {
  return <Watch />
}
