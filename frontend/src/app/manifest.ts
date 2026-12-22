// The app file (OVERHAUL.md section 7.1). Served at /manifest.webmanifest.
import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Clipchain',
    short_name: 'Clipchain',
    description: 'Film something unusual. The machine scores how rare it is.',
    start_url: '/score',
    scope: '/',
    display: 'standalone',
    background_color: '#030305',
    theme_color: '#030305',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    screenshots: [
      { src: '/screenshots/feed.png', sizes: '780x1688', type: 'image/png', form_factor: 'narrow', label: 'Feed the machine a video' },
      { src: '/screenshots/verdict.png', sizes: '780x1688', type: 'image/png', form_factor: 'narrow', label: 'A clip scored for how rare it is' },
    ],
    shortcuts: [
      { name: 'Feed', url: '/score', icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }] },
      { name: 'Your chain', url: '/chain', icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }] },
    ],
    // Android: share a video from the gallery into the app. The service worker
    // receives it (src/pwa/sw.ts).
    share_target: {
      action: '/share-target',
      method: 'post',
      enctype: 'multipart/form-data',
      params: {
        files: [{ name: 'video', accept: ['video/mp4', 'video/quicktime', 'video/webm', '.mp4', '.m4v', '.mov', '.webm'] }],
      },
    },
  }
}
