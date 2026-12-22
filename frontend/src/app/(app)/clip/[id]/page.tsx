import type { Metadata } from 'next'
import { ClipView } from '@/block/ClipView'
import { fetchClip, fetchConfig, siteOrigin } from '@/block/server'
import { verdictOf } from '@/block/copy'
import { DEFAULT_CONFIG } from '@/block/defaults'

interface Props {
  params: Promise<{ id: string }>
  searchParams: Promise<{ mock?: string }>
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ id }, { mock }] = await Promise.all([params, searchParams])
  const [{ clip, missing }, config, origin] = await Promise.all([fetchClip(id, mock), fetchConfig(), siteOrigin()])
  const verdict = clip && verdictOf(clip, config ?? DEFAULT_CONFIG)
  const name = verdict ? [verdict.score, verdict.big].filter(Boolean).join(' ') : clip ? 'Chewing' : missing ? 'No block here' : 'A block'
  const title = `${name} | Clipchain`
  const description = verdict?.plain ?? 'A clip scored for how rare it is, with the reasons.'
  return {
    metadataBase: origin,
    title,
    description,
    // Blocks are for people who were given the link.
    robots: { index: false },
    openGraph: { title, description, type: 'website', siteName: 'Clipchain', url: `/clip/${id}` },
    twitter: { card: 'summary_large_image', title, description },
  }
}

export default async function BlockPage({ params, searchParams }: Props) {
  const [{ id }, { mock }] = await Promise.all([params, searchParams])
  const [{ clip, missing }, config] = await Promise.all([fetchClip(id, mock), fetchConfig()])
  return <ClipView key={id} id={id} initial={clip} initialConfig={config} missing={missing} />
}
