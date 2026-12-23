/// <reference lib="webworker" />
// The service worker. Built by app/serwist/[path]/route.ts and served at
// /serwist/sw.js with the whole site as its scope.
//
// Kept on the device: the app's own files, the clip list, the last 50 results
// and the app's pages. Never kept: videos, stills, uploads, /api/auth,
// /api/admin, or anything else under /api. See OVERHAUL.md section 7.
import { ExpirationPlugin, NetworkFirst, NetworkOnly, Serwist, type PrecacheEntry, type SerwistPlugin } from 'serwist'
import { keepShared } from '../score/shared'
import { setBadge } from './badge'

declare global {
  interface WorkerGlobalScope {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined
  }
}
declare const self: ServiceWorkerGlobalScope

const PAGES = 'cc-pages'
const LISTS = 'cc-clip-lists'
const RESULTS = 'cc-clips'
// What belongs to whoever is signed in. Emptied when that changes.
const PRIVATE = [PAGES, LISTS, RESULTS]

const RESULT = /^\/api\/clips\/[0-9a-f-]{36}$/
const APP_PAGE = /^\/(watch|score|chain|you|clip\/[^/]+)$/
const UNFINISHED = ['processing', 'awaiting_upload']

const forget = () => Promise.all(PRIVATE.map((name) => caches.delete(name)))

/**
 * A server that answers with an error is as good as none when a saved copy
 * exists. (With the API stopped, the website's own /api pass-through answers
 * 500, so this is also what "the server is down" looks like.)
 */
const preferSaved = (cacheName: string): SerwistPlugin => ({
  fetchDidSucceed: async ({ request, response }) => {
    if (response.status >= 500 && (await caches.match(request, { cacheName, ignoreVary: true }))) throw new Error('server error')
    if (response.status === 401) await forget()
    if (response.status === 404) await (await caches.open(cacheName)).delete(request, { ignoreVary: true })
    return response
  },
})

/** The number on the icon follows the chain whenever it loads. */
const countUnclaimed: SerwistPlugin = {
  fetchDidSucceed: async ({ response }) => {
    if (response.ok) {
      const data = await response.clone().json().catch(() => null)
      if (typeof data?.unclaimed?.count === 'number') await setBadge(data.unclaimed.count)
    }
    return response
  },
}

const onlyGood: SerwistPlugin = { cacheWillUpdate: async ({ response }) => (response.status === 200 ? response : null) }

/** Results only: a clip still being worked on must show when contact is lost. */
const onlyFinished: SerwistPlugin = {
  cacheWillUpdate: async ({ response }) => {
    if (response.status !== 200) return null
    const clip = await response.clone().json().catch(() => null)
    return clip && !UNFINISHED.includes(clip.status) ? response : null
  },
}

const offlinePage: SerwistPlugin = { handlerDidError: async () => serwist.matchPrecache('/offline') }

/** /score?clip=x and /score are one page. */
const onePerPath: SerwistPlugin = { cacheKeyWillBeUsed: async ({ request }) => new URL(request.url).pathname }

const pages = new NetworkFirst({
  cacheName: PAGES,
  networkTimeoutSeconds: 8,
  matchOptions: { ignoreVary: true },
  plugins: [onePerPath, onlyGood, new ExpirationPlugin({ maxEntries: 60 }), offlinePage],
})

const serwist: Serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  precacheOptions: { cleanupOutdatedCaches: true },
  // A new version waits until the person presses Refresh (see register.ts).
  skipWaiting: false,
  clientsClaim: true,
  navigationPreload: false,
  runtimeCaching: [
    {
      matcher: ({ sameOrigin, url }) => sameOrigin && url.pathname === '/api/clips',
      handler: new NetworkFirst({
        cacheName: LISTS,
        networkTimeoutSeconds: 8,
        matchOptions: { ignoreVary: true },
        plugins: [preferSaved(LISTS), countUnclaimed, onlyGood, new ExpirationPlugin({ maxEntries: 10 })],
      }),
    },
    {
      matcher: ({ sameOrigin, url }) => sameOrigin && RESULT.test(url.pathname),
      handler: new NetworkFirst({
        cacheName: RESULTS,
        networkTimeoutSeconds: 8,
        matchOptions: { ignoreVary: true },
        plugins: [preferSaved(RESULTS), onlyFinished, new ExpirationPlugin({ maxEntries: 50 })],
      }),
    },
    {
      matcher: ({ request, sameOrigin, url }) => sameOrigin && request.mode === 'navigate' && APP_PAGE.test(url.pathname),
      handler: pages,
    },
    {
      // Every other page: from the network, or the offline page.
      matcher: ({ request, sameOrigin, url }) => sameOrigin && request.mode === 'navigate' && !url.pathname.startsWith('/api/'),
      handler: new NetworkOnly({ plugins: [offlinePage] }),
    },
  ],
})

/** Fetches app pages ahead of time, so they open with no signal. */
async function keepPages(paths: string[]) {
  const cache = await caches.open(PAGES)
  await Promise.all(
    [...new Set(paths)]
      .filter((path) => APP_PAGE.test(path))
      .map(async (path) => {
        const response = await fetch(path, { headers: { Accept: 'text/html' } }).catch(() => null)
        if (response?.status === 200 && !response.redirected) await cache.put(path, response)
      }),
  )
}

// A new version's pages name new files, so the old saved pages go with it.
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.delete(PAGES))
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'KEEP_PAGES' && Array.isArray(event.data.paths)) event.waitUntil(keepPages(event.data.paths))
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  const path = url.pathname

  // A video shared from the gallery. The server never sees it until the person
  // presses Feed it.
  if (request.method === 'POST' && path === '/share-target') {
    event.respondWith(
      (async () => {
        let kept = false
        try {
          const file = (await request.formData()).get('video')
          if (file instanceof File && file.size > 0) {
            await keepShared(file)
            kept = true
          }
        } catch {
          // No room, or storage is blocked. /score says it did not arrive.
        }
        return Response.redirect(`/score?shared=${kept ? 1 : 'failed'}`, 303)
      })(),
    )
    return
  }

  // Signing out: forget what was saved and stop this phone's notifications.
  if (request.method === 'POST' && (path === '/api/auth/sign-out' || path === '/api/auth/revoke-sessions')) {
    event.respondWith(
      (async () => {
        const response = await fetch(request)
        if (response.ok) {
          await forget()
          await (await self.registration.pushManager?.getSubscription())?.unsubscribe()
          await setBadge(0)
        }
        return response
      })(),
    )
    return
  }

  // Signing in, or changing what is on the account: saved copies are out of date.
  const changes =
    (request.method !== 'GET' && (path.startsWith('/api/auth/') || path === '/api/me' || path.startsWith('/api/me/') || /^\/api\/clips\/[^/]+$/.test(path))) ||
    path.startsWith('/api/auth/callback/')
  if (changes) event.waitUntil(forget())
})

interface Push {
  title?: string
  body?: string
  url?: string
  badge?: number
  tag?: string
}

self.addEventListener('push', (event) => {
  let data: Push = {}
  try {
    data = event.data?.json() ?? {}
  } catch {
    // Still show something: iPhone drops apps whose pushes show nothing.
  }
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title ?? 'Clipchain', {
        body: data.body,
        tag: data.tag,
        icon: '/icons/icon-192.png',
        badge: '/icons/badge-96.png',
        data: { url: data.url ?? '/score' },
      }),
      typeof data.badge === 'number' ? setBadge(data.badge) : null,
    ]),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url ?? '/score', self.location.origin)
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window' })
      const open = windows.find((client) => new URL(client.url).pathname === target.pathname) ?? windows[0]
      if (!open) return void (await self.clients.openWindow(target.href))
      await open.focus()
      // The app moves itself, so an upload in that window keeps going.
      if (new URL(open.url).pathname !== target.pathname) open.postMessage({ type: 'OPEN', url: target.pathname })
    })(),
  )
})

// The push service replaced the subscription: tell the server the new one.
self.addEventListener('pushsubscriptionchange', (event) => {
  const change = event as ExtendableEvent & { oldSubscription?: PushSubscription; newSubscription?: PushSubscription }
  change.waitUntil(
    (async () => {
      const fresh = change.newSubscription ?? (change.oldSubscription && (await self.registration.pushManager.subscribe(change.oldSubscription.options)))
      if (!fresh) return
      await fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fresh) })
    })(),
  )
})

serwist.addEventListeners()
