'use client'
// Notifications from the page's side: what is possible here, turning them on and
// off for this device, and the account's three switches.
import { useCallback, useEffect, useState } from 'react'
import { isIOS, isStandalone } from './platform'

/** ready: can be turned on. on: this device is subscribed. off: the server has them switched off. */
export type PushState = 'loading' | 'ready' | 'on' | 'blocked' | 'install-first' | 'unsupported' | 'off'
export type Switch = 'scoreReady' | 'decided' | 'bountySent'
export type Switches = Record<Switch, boolean>

async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    cache: 'no-store',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) throw Object.assign(new Error('request failed'), { status: response.status })
  return (await response.json()) as T
}

export const getSwitches = () => api<Switches>('/push')
export const setSwitches = (changes: Partial<Switches>) => api<Switches>('/push', 'PATCH', changes)

let key: Promise<string | null> | null = null

/** The server's public key, or null when notifications are switched off. */
const publicKey = () =>
  (key ??= api<{ push?: { publicKey: string } | null }>('/config')
    .then((config) => config.push?.publicKey ?? null)
    .catch(() => {
      key = null
      return null
    }))

const bytes = (base64url: string) =>
  Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

const madeWith = (subscription: PushSubscription, serverKey: string) => {
  const used = subscription.options.applicationServerKey
  return !used || String(new Uint8Array(used)) === String(bytes(serverKey))
}

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** The worker registers after the page loads; in development there is none. */
const worker = () =>
  Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('no service worker')), 10_000)),
  ])

const current = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()

export async function pushState(): Promise<PushState> {
  const serverKey = await publicKey()
  if (!serverKey) return 'off'
  // An iPhone only has notifications once the app is installed.
  if (isIOS() && !isStandalone()) return 'install-first'
  if (!supported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  if (Notification.permission !== 'granted') return 'ready'
  const subscription = await current()
  return subscription && madeWith(subscription, serverKey) ? 'on' : 'ready'
}

/** Call straight from a press: Safari asks for permission only then. */
export async function turnOn(): Promise<PushState> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'ready'
  const serverKey = await publicKey()
  if (!serverKey) return 'off'
  const { pushManager } = await worker()
  let subscription = await pushManager.getSubscription()
  if (subscription && !madeWith(subscription, serverKey)) {
    await subscription.unsubscribe()
    subscription = null
  }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(serverKey) })
  await api('/push', 'POST', subscription)
  return 'on'
}

/** Stops notifications on this device. */
export async function turnOff() {
  const subscription = await current()
  if (!subscription) return
  await api('/push', 'DELETE', { endpoint: subscription.endpoint }).catch(() => {})
  await subscription.unsubscribe()
}

/**
 * For a "tell me" button about one kind of news. 'on' means that news will
 * really arrive here: this device is subscribed and the account wants it.
 */
export function usePing(kind: Switch) {
  const [state, setState] = useState<PushState>('loading')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    void (async () => {
      let next = await pushState().catch((): PushState => 'unsupported')
      if (next === 'on') {
        try {
          // The account may have changed since this device subscribed.
          await api('/push', 'POST', await current())
          if (!(await getSwitches())[kind]) next = 'ready'
        } catch {
          next = 'ready'
        }
      }
      if (live) setState(next)
    })()
    return () => {
      live = false
    }
  }, [kind])

  const ping = useCallback(async () => {
    setBusy(true)
    setFailed(false)
    try {
      const next = await turnOn()
      if (next === 'on') await setSwitches({ [kind]: true })
      setState(next)
    } catch {
      setFailed(true)
    }
    setBusy(false)
  }, [kind])

  return { state, busy, failed, ping }
}
