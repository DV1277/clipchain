'use client'
// Scene 3. The goo is loaded only once someone scrolls, touches or types, so it
// never competes with the first screen. A real clip goes to /score in memory.
import { WarningCircle } from '@phosphor-icons/react'
import { useRouter } from 'next/navigation'
import { ComponentType, ReactNode, useEffect, useRef, useState } from 'react'
import type { GooBox } from '@/goo/GooBox'
import { setPendingFile } from '@/score/pending'
import type { ExampleClip } from '@/stage/examples'
import { Glitch } from '@/ui/Glitch'

type Goo = typeof GooBox extends (props: infer P) => unknown ? ComponentType<P> : never

const isVideo = (file: File) => file.type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(file.name)
const WAKE = ['scroll', 'pointerdown', 'pointermove', 'keydown', 'focusin'] as const

export function GooScene() {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [goo, setGoo] = useState<{ Box: Goo; clips: ExampleClip[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let asked = false
    const load = () => {
      if (asked) return
      asked = true
      stop()
      Promise.all([import('@/goo/GooBox'), import('@/stage/examples')]).then(([m, e]) => setGoo({ Box: m.GooBox, clips: e.FEED_CLIPS }))
    }
    const stop = () => WAKE.forEach((e) => removeEventListener(e, load))
    WAKE.forEach((e) => addEventListener(e, load, { passive: true }))
    // Arriving part-way down the page counts as scrolling there.
    if (scrollY > 0 || location.hash) load()
    return stop
  }, [])

  const feed = (file: File) => {
    if (!isVideo(file)) return setError(`${file.name} is not a video. Use an MP4, MOV or WebM file.`)
    setError(null)
    setPendingFile(file)
    router.push('/score')
  }

  const heading: ReactNode = (
    <>
      <div id="feed-title">
        <Glitch text="Feed the machine" className="r-goo__heading" />
      </div>
      <p className="r-goo__how">Drag a clip into the goo. Or just tap one.</p>
      <div className="l-pick">
        <button type="button" className="r-btn r-btn--second r-btn--small" onClick={() => input.current?.click()}>
          <span className="r-btn__face">Use your own clip</span>
        </button>
        <input
          ref={input}
          type="file"
          accept="video/mp4,video/quicktime,video/webm"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) feed(file)
            e.target.value = ''
          }}
        />
        {error ? (
          <p className="l-pick__error" role="alert">
            <WarningCircle size={18} weight="bold" aria-hidden />
            {error}
          </p>
        ) : (
          <p>The three examples show their real scores. Tapping one uploads nothing.</p>
        )}
      </div>
    </>
  )

  return (
    <div id="feed" className="l-feed">
      {goo ? (
        <goo.Box clips={goo.clips} onFile={feed} heading={heading} />
      ) : (
        <section
          className="r-goo"
          aria-labelledby="feed-title"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const file = e.dataTransfer.files[0]
            if (file) feed(file)
          }}
        >
          {heading}
          <div className="r-goo__mouth" data-flat>
            <div className="r-goo__idle">
              <b>Hungry.</b>
              MP4, MOV or WebM
              <br />
              60 seconds max
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
