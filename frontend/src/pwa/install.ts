// Installing the app. Android and desktop browsers offer it through
// beforeinstallprompt; iPhone only through its share menu. Imported by the root
// layout, so the browser's offer is caught whenever it comes.
import { useSyncExternalStore } from 'react'
import { canAddToHome, isStandalone } from './platform'

interface InstallPrompt extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/** prompt: our button works. ios: show the steps. none: the browser offers nothing. */
export type InstallWay = 'loading' | 'prompt' | 'ios' | 'installed' | 'none'

let offer: InstallPrompt | null = null
let justInstalled = false
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((l) => l())

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    offer = event as InstallPrompt
    changed()
  })
  window.addEventListener('appinstalled', () => {
    offer = null
    justInstalled = true
    changed()
  })
}

const way = (): InstallWay => (justInstalled || isStandalone() ? 'installed' : offer ? 'prompt' : canAddToHome() ? 'ios' : 'none')

export const useInstall = () =>
  useSyncExternalStore(
    (change) => {
      listeners.add(change)
      return () => void listeners.delete(change)
    },
    way,
    (): InstallWay => 'loading',
  )

/** Opens the browser's own install dialog. An offer can be used once. */
export async function install() {
  const current = offer
  if (!current) return
  await current.prompt()
  await current.userChoice
  offer = null
  changed()
}
