import type { Metadata } from 'next'
import { ClaimLink } from './ClaimLink'

// The code in this address decides where money goes: keep it out of search
// results and out of the Referer header.
export const metadata: Metadata = { title: 'Claim your bounty · Clipchain', robots: { index: false }, referrer: 'no-referrer' }

export default async function ClaimLinkPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  return <ClaimLink code={code} />
}
