// Registers the service worker once the page has loaded and is idle, so it
// never delays what is on screen, and notices when a new version is waiting.
// Nothing here reloads the page unless applyUpdate() is called from a press.
import { useSyncExternalStore } from 'react'

const HOUR_MS = 60 * 60 * 1000

let waiting: ServiceWorker | null = null
let started = false
const listeners = new Set<() => void>()

function found(worker: ServiceWorker) {
  waiting = worker
  listeners.forEach((l) => l())
}

async function start() {
  const registration = await navigator.serviceWorker.register('/serwist/sw.js', { scope: '/', updateViaCache: 'none' })
  if (registration.waiting && navigator.serviceWorker.controller) found(registration.waiting)
  registration.addEventListener('updatefound', () => {
    const next = registration.installing
    next?.addEventListener('statechange', () => {
      // With no controller this is the first install, not a new version.
      if (next.state === 'installed' && navigator.serviceWorker.controller) found(next)
    })
  })
  // An installed app can stay open for days.
  let checked = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - checked < HOUR_MS) return
    checked = Date.now()
    void registration.update().catch(() => {})
  })
}

export function register() {
  // The development server has no built files to save.
  if (started || process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return
  started = true
  const soon = () => {
    const run = () => void start().catch((err) => console.warn('[clipchain] no offline support:', err))
    if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 4000 })
    else setTimeout(run, 1500)
  }
  if (document.readyState === 'complete') soon()
  else window.addEventListener('load', soon, { once: true })
}

export const useUpdateWaiting = () =>
  useSyncExternalStore(
    (change) => {
      listeners.add(change)
      return () => void listeners.delete(change)
    },
    () => waiting !== null,
    () => false,
  )

/** Switches to the waiting version and reloads. */
export function applyUpdate() {
  const reload = () => window.location.reload()
  navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true })
  waiting?.postMessage({ type: 'SKIP_WAITING' })
  // Another window may have switched already, and then nothing changes here.
  setTimeout(reload, 3000)
}

/** Asks the worker to save these app pages. */
export async function keepPages(paths: string[]) {
  if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator) || !navigator.onLine) return
  const registration = await navigator.serviceWorker.ready
  registration.active?.postMessage({ type: 'KEEP_PAGES', paths })
}
