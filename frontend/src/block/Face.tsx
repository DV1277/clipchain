'use client'
// What stands for the clip: the video on the device that filmed it, a still for
// its owner elsewhere, and a pattern made from the file's hash for everyone else.
import { CSSProperties, useEffect, useRef, useState } from 'react'
import { Pause, Play } from '@phosphor-icons/react'
import { hashColors } from './hash'

export function HashFace({ sha256 }: { sha256: string | null }) {
  return (
    <div className="face face--hash" role="img" aria-label={sha256 ? 'A pattern made from the file’s fingerprint' : 'No picture for this clip'}>
      {hashColors(sha256).map((color, i) => (
        <i key={i} style={{ background: color }} />
      ))}
    </div>
  )
}

export function StillFace({ src, sha256 }: { src: string; sha256: string | null }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <HashFace sha256={sha256} />
  return (
    <div className="face">
      <img
        src={src}
        alt="A frame from the clip"
        ref={(img) => {
          // It may have failed before React was listening.
          if (img?.complete && !img.naturalWidth) setFailed(true)
        }}
        onError={() => setFailed(true)}
      />
    </div>
  )
}

interface VideoProps {
  blob: Blob
  start?: number
  end?: number
  /** Which moment to show while paused. Follows the trim handle being moved. */
  peek?: number
  /** False while the machine chews: a still picture, with no control. */
  controls?: boolean
  /** Width over height, when already known, so the box does not jump as it loads. */
  ratio?: number
  /** Drawn instead when this browser cannot play the format. */
  fallback: React.ReactNode
}

/** A local file. It never plays by itself, so nothing flashes unasked. */
export function VideoFace({ blob, start = 0, end, peek = start, controls = true, ratio, fallback }: VideoProps) {
  const ref = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  // Tall phone video and wide video both stay readable without towering.
  const style = ratio ? ({ '--ratio': Math.min(1.78, Math.max(0.8, ratio)) } as CSSProperties) : undefined
  // Made and revoked in the same effect, so a remount never holds a dead address.
  const [url, setUrl] = useState<string>()

  useEffect(() => {
    const next = URL.createObjectURL(blob)
    setUrl(next)
    setFailed(false)
    return () => URL.revokeObjectURL(next)
  }, [blob])

  useEffect(() => {
    const video = ref.current
    if (!video || video.readyState === 0) return
    video.pause()
    video.currentTime = Math.max(0.05, peek)
  }, [peek])

  if (failed) return <>{fallback}</>

  return (
    <div className="face" style={style}>
      <video
        ref={ref}
        src={url}
        muted
        playsInline
        preload="auto"
        aria-label="Your clip"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget
          if (!v.videoWidth) setFailed(true)
          v.currentTime = Math.max(0.05, start)
        }}
        onError={() => setFailed(true)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => {
          const v = e.currentTarget
          if (end !== undefined && v.currentTime >= end) v.currentTime = start
        }}
        onEnded={(e) => {
          e.currentTarget.currentTime = start
          void e.currentTarget.play()
        }}
      />
      {controls && (
        <button
          type="button"
          className="face__play"
          data-playing={playing || undefined}
          aria-label={playing ? 'Pause the clip' : 'Play the clip'}
          onClick={() => {
            const v = ref.current
            if (!v) return
            if (!v.paused) return v.pause()
            if (v.currentTime < start || (end !== undefined && v.currentTime >= end - 0.1)) v.currentTime = start
            void v.play().catch(() => setFailed(true))
          }}
        >
          <span>{playing ? <Pause size={22} weight="bold" /> : <Play size={22} weight="bold" />}</span>
        </button>
      )}
    </div>
  )
}
