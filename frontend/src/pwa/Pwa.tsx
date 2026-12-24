'use client'
// Everything the installed app needs on every page. Kept small: the rest is
// loaded only when there is something to show or send.
import { ComponentType, useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import './install'
import { keepPages, register, useUpdateWaiting } from './register'
import { mayBeWaiting } from './waitingDb'

type Load = () => Promise<{ default: ComponentType }>
const updateNotice: Load = () => import('./UpdateNotice')
const installCard: Load = () => import('./InstallCard')

/** Fetched when first shown, in the browser only. next/dynamic does this too, but adds its own code to every page. */
function Later({ load }: { load: Load }) {
  const [Part, setPart] = useState<ComponentType | null>(null)
  useEffect(() => {
    void load()
      .then((m) => setPart(() => m.default))
      .catch(() => {})
  }, [load])
  return Part && <Part />
}

export function Pwa() {
  const path = usePathname()
  const router = useRouter()
  const update = useUpdateWaiting()

  useEffect(() => {
    register()
  }, [])

  // A tapped notification asks an open window to move itself.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN' && typeof event.data.url === 'string') router.push(event.data.url)
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [router])

  // The pages people come back to are saved for when there is no signal.
  useEffect(() => {
    if (path === '/score' || path === '/chain' || path === '/watch' || path.startsWith('/clip/')) void keepPages(['/score', '/chain', '/watch', path])
  }, [path])

  // A clip waiting for signal goes from wherever the app is open. /score does
  // its own, so it is not sent from under someone picking another.
  useEffect(() => {
    if (path === '/score') return
    const send = async () => {
      if (!navigator.onLine) return
      const unfinished = localStorage.getItem('cc-resume') !== null
      if (!unfinished) {
        if (!(await mayBeWaiting())) return
        const { peekWaiting } = await import('./waiting')
        if (!(await peekWaiting())) return
      }
      const { resumeSaved } = await import('@/score/uploader')
      await resumeSaved()
    }
    const go = () => void send().catch(() => {})
    go()
    window.addEventListener('online', go)
    return () => window.removeEventListener('online', go)
  }, [path])

  return (
    <>
      {update && <Later load={updateNotice} />}
      {path === '/score' && <Later load={installCard} />}
    </>
  )
}
