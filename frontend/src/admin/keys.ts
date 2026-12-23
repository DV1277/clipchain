import { useEffect, useRef } from 'react'

/** A field that takes letters. Keys never act while one has focus. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.matches('textarea, select, input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])'))

/** Single-letter shortcuts. Modified keys stay the browser's (Cmd+R reloads). */
export function useKeys(enabled: boolean, keys: Record<string, () => void>) {
  const latest = useRef(keys)
  useEffect(() => {
    latest.current = keys
  })
  useEffect(() => {
    if (!enabled) return
    const down = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return
      const run = latest.current[e.key.toLowerCase()]
      if (!run) return
      // Or the letter would be typed into the field the key is about to focus.
      e.preventDefault()
      run()
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [enabled])
}
