import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/site/url'

/** Public pages that may be indexed. Privacy and terms are noindex until reviewed. */
export default function sitemap(): MetadataRoute.Sitemap {
  return ['/', '/score', '/scoring', '/accuracy', '/report'].map((path) => ({ url: new URL(path, SITE_URL).toString() }))
}
