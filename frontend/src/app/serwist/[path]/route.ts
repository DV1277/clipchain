// Builds and serves the service worker (src/pwa/sw.ts) at /serwist/sw.js.
// Turbopack has no plugin for this, so Serwist does it from a route.
import { randomUUID } from 'node:crypto'
import { createSerwistRoute } from '@serwist/turbopack'

export const { dynamic, dynamicParams, revalidate, generateStaticParams, GET } = createSerwistRoute({
  swSrc: 'src/pwa/sw.ts',
  useNativeEsbuild: true,
  // The app's own files, saved when the worker installs. Screenshots and the
  // landing page's pictures are not part of the app.
  globPatterns: ['.next/static/**/*.{js,css,woff2}', 'public/icons/*.png', 'public/logo.png'],
  additionalPrecacheEntries: [{ url: '/offline', revision: randomUUID() }],
})
