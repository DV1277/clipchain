'use client'
import { useEffect, useState } from 'react'

const QUERY = '(prefers-reduced-motion: reduce)'

/** True when motion should stop: the system setting, or `data-calm` on <html> (the lab's switch). */
export function isCalm(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia(QUERY).matches || document.documentElement.dataset.calm === 'true'
}

export function useCalm(): boolean {
  const [calm, setCalm] = useState(false)
  useEffect(() => {
    const media = window.matchMedia(QUERY)
    const update = () => setCalm(isCalm())
    update()
    media.addEventListener('change', update)
    const watch = new MutationObserver(update)
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-calm'] })
    return () => {
      media.removeEventListener('change', update)
      watch.disconnect()
    }
  }, [])
  return calm
}
