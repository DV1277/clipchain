'use client'
// Offered once, after the first score, never on arrival. It sits in the calm
// part under the verdict, so it covers nothing and interrupts nothing.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useShell } from '@/block/nav'
import { Button } from '@/ui/Button'
import { install, useInstall } from './install'
import { InstallSteps } from './InstallSteps'
import '@/ui/rare.css'
import './pwa.css'

const SEEN = 'cc-install-offered'
const seen = () => {
  try {
    return localStorage.getItem(SEEN) !== null
  } catch {
    return true // storage is blocked, so "once" cannot be kept
  }
}
const remember = () => {
  try {
    localStorage.setItem(SEEN, '1')
  } catch {
    // As above.
  }
}

export default function InstallCard() {
  const verdict = useShell((s) => s.verdict)
  const way = useInstall()
  const [host, setHost] = useState<HTMLElement | null>(null)
  const [closed, setClosed] = useState(false)
  const card = useRef<HTMLElement>(null)
  const offered = way === 'prompt' || way === 'ios'

  useEffect(() => {
    if (!verdict || !offered || seen()) return
    // A real score only: not an unfinished upload or a failure.
    const after = document.querySelector('article.v[data-kind="score"] .v__after')
    if (!after) return
    const element = document.createElement('div')
    after.prepend(element)
    setHost(element)
    return () => {
      element.remove()
      setHost(null)
    }
  }, [verdict, offered])

  // It counts as shown once it has really been on screen.
  useEffect(() => {
    const element = card.current
    if (!element) return
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && remember(), { threshold: 0.6 })
    observer.observe(element)
    return () => observer.disconnect()
  }, [host])

  if (!host || closed || !offered) return null
  const dismiss = () => {
    remember()
    setClosed(true)
  }

  return createPortal(
    <section ref={card} className="pwa__card" aria-labelledby="install-title">
      <img src="/icons/icon-192.png" alt="" width={48} height={48} />
      <div>
        <h2 id="install-title">{way === 'ios' ? 'Put Clipchain on your Home Screen' : 'Install Clipchain'}</h2>
        <p>Opens like an app, and your saved clips show with no signal.</p>
        {way === 'ios' && <InstallSteps />}
        <div className="pwa__acts">
          {way === 'prompt' ? (
            <>
              <Button small onClick={() => void install().then(dismiss)}>
                Install
              </Button>
              <button type="button" className="plainbtn" onClick={dismiss}>
                Not now
              </button>
            </>
          ) : (
            <button type="button" className="plainbtn" onClick={dismiss}>
              Got it
            </button>
          )}
        </div>
      </div>
    </section>,
    host,
  )
}
