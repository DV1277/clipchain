'use client'
// The goo, hungry. The whole mouth is the button: tap to pick or record, or
// drop a file on it from a desktop.
import { useEffect, useRef, useState } from 'react'
import { WarningCircle } from '@phosphor-icons/react'
import type { GooBox } from '@/goo/GooBox'
import { Glitch } from '@/ui/Glitch'

const HANDOVER_MS = 400

interface Props {
  onFile: (file: File) => void
  /** The picked file is being read. */
  reading: boolean
  maxSeconds: number
  error: string | null
}

export function Picker({ onFile, reading, maxSeconds, error }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [handing, setHanding] = useState(false)
  const [slow, setSlow] = useState(false)
  // The goo arrives after the page does, and never holds it up.
  const [Goo, setGoo] = useState<typeof GooBox | null>(null)
  useEffect(() => {
    let live = true
    void import('@/goo/GooBox').then((m) => live && setGoo(() => m.GooBox))
    return () => {
      live = false
    }
  }, [])

  // A phone can take a while to hand a video over after it is chosen. The
  // picker closing without a file arriving is the only sign of that.
  useEffect(() => {
    const el = input.current!
    let opened = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const done = () => {
      opened = false
      clearTimeout(timer)
      setHanding(false)
    }
    const open = () => {
      done()
      opened = true
    }
    const back = () => {
      if (!opened || document.visibilityState === 'hidden') return
      clearTimeout(timer)
      timer = setTimeout(() => setHanding(true), HANDOVER_MS)
    }
    el.addEventListener('click', open)
    el.addEventListener('change', done)
    el.addEventListener('cancel', done)
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => {
      clearTimeout(timer)
      el.removeEventListener('click', open)
      el.removeEventListener('change', done)
      el.removeEventListener('cancel', done)
      window.removeEventListener('focus', back)
      document.removeEventListener('visibilitychange', back)
    }
    // The goo's arrival replaces the input, so listen to the new one.
  }, [Goo])

  useEffect(() => {
    if (!reading) return setSlow(false)
    const timer = setTimeout(() => setSlow(true), HANDOVER_MS)
    return () => clearTimeout(timer)
  }, [reading])

  const waiting = handing || slow

  const mouth = (
    <>
      <h1 className="pick__title">
        <span className="r-vh">Feed the machine</span>
        <span aria-hidden>
          <Glitch as="span" text="Feed the machine" className="pick__heading" />
        </span>
      </h1>
      <label className="pick__mouth">
        <input
          ref={input}
          className="r-vh"
          type="file"
          accept="video/*,.mp4,.m4v,.mov,.webm"
          onChange={(e) => {
            const file = e.target.files?.[0]
            // Cleared, so the same file can be picked again after an error.
            e.target.value = ''
            if (file) onFile(file)
          }}
        />
        <b className="r-big">Hungry.</b>
        <span className="pick__tap">Tap to pick or record now</span>
        <span className="pick__drop">Or drop a video here</span>
        <small className="r-data">MP4, MOV or WebM. {maxSeconds} seconds max.</small>
      </label>
    </>
  )

  return (
    <div className="pick">
      {Goo ? (
        <Goo clips={[]} onFile={onFile} heading={mouth} />
      ) : (
        <section className="r-goo">{mouth}</section>
      )}
      <div className="pick__under">
        <p role="status" className="pick__wait">
          {waiting ? 'Your phone is getting the video ready.' : ''}
        </p>
        {error && (
          <p role="alert" className="pick__error">
            <WarningCircle size={20} weight="bold" aria-hidden />
            {error}
          </p>
        )}
        <p>
          The machine scores how rare your clip is. Rare ones pay a bounty in test SOL. <b>Nothing is sent until you press Feed it.</b>
        </p>
      </div>
    </div>
  )
}
