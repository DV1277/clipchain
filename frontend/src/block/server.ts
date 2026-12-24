// The block page's read of one clip, made on the server. It passes the
// visitor's cookies on, so the owner's page arrives as the owner's page.
import { cache } from 'react'
import { headers } from 'next/headers'
import type { ApiConfig } from '@shared/api.ts'
import type { FlowClip } from '@shared/flow.ts'

// Relative addresses do not work on the server, so this one is absolute.
const ORIGIN = (process.env.API_ORIGIN || 'http://localhost:3001').replace(/\/+$/, '')

async function read<T>(path: string, cookie: string | null): Promise<{ status: number; data: T | null }> {
  try {
    const res = await fetch(`${ORIGIN}/api${path}`, {
      cache: 'no-store',
      headers: cookie ? { cookie } : undefined,
      signal: AbortSignal.timeout(4000),
    })
    return { status: res.status, data: res.ok ? ((await res.json()) as T) : null }
  } catch {
    // The browser tries again through /api.
    return { status: 0, data: null }
  }
}

export interface ServerClip {
  clip: FlowClip | null
  /** The server says there is no such clip, as opposed to not answering. */
  missing: boolean
}

async function readClip(id: string, mock: string | undefined, cookie: () => Promise<string | null>): Promise<ServerClip> {
  if (process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_API_MOCK === '1') {
    const { sampleClip, SAMPLE_NAMES } = await import('./samples')
    const name = [mock, id.replace(/^mock-/, '')].find((n) => (SAMPLE_NAMES as readonly string[]).includes(n ?? ''))
    return { clip: name ? sampleClip(name as (typeof SAMPLE_NAMES)[number], id) : null, missing: id.endsWith('404') }
  }
  const { status, data } = await read<FlowClip>(`/clips/${encodeURIComponent(id)}`, await cookie())
  return { clip: data, missing: status === 404 || status === 400 }
}

export const fetchClip = cache((id: string, mock?: string) => readClip(id, mock, async () => (await headers()).get('cookie')))

/** What a stranger gets, whoever is asking. For the share picture: it is passed
 *  on to others, so a page hidden from them must not show in it. */
export const fetchPublicClip = (id: string) => readClip(id, undefined, async () => null)

export const fetchConfig = cache(async (): Promise<ApiConfig | null> => {
  if (process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_API_MOCK === '1') return null
  return (await read<ApiConfig>('/config', null)).data
})

/** Where this site is, for the absolute addresses share previews need. */
export async function siteOrigin() {
  const fixed = process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL
  if (fixed) return new URL(fixed)
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000'
  const proto = h.get('x-forwarded-proto')?.split(',')[0] ?? (host.startsWith('localhost') ? 'http' : 'https')
  return new URL(`${proto}://${host}`)
}
