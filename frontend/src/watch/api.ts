// The feed and guessing. The contract is shared/watch.ts.
import type { CallLevel, FeedResponse, Reveal } from '@shared/watch.ts'
import { call } from '@/session/api'

export function getFeed(cursor: string | null, kind: string) {
  const query = new URLSearchParams({ sort: 'newest' })
  if (kind) query.set('kind', kind)
  if (cursor) query.set('cursor', cursor)
  return call<FeedResponse>('GET', `/feed?${query}`)
}

export const sendCall = (watchId: string, level: CallLevel) =>
  call<Reveal>('POST', `/clips/${encodeURIComponent(watchId)}/call`, { level })
