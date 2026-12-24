import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/site/url'

/** Public pages that may be indexed. */
export default function sitemap(): MetadataRoute.Sitemap {
  return ['/', '/score', '/scoring', '/accuracy', '/privacy', '/terms', '/report'].map((path) => ({ url: new URL(path, SITE_URL).toString() }))
}
