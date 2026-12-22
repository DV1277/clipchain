import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/site/url'

// Privacy and terms are not disallowed: a crawler has to read them to see noindex.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/', disallow: '/lab' }, sitemap: new URL('/sitemap.xml', SITE_URL).toString() }
}
