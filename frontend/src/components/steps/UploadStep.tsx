'use client'
import { DragEvent, useEffect, useRef, useState } from 'react'
import { ApiConfig, createUpload, putFile } from '@/lib/api'
import { Button, Notice, Panel, StepHeader } from '@/components/ui'
import { errorText, formatSize } from '@/lib/text'
import { shrinkClip } from '@/lib/shrink'

const TYPES = ['video/mp4', 'video/quicktime', 'video/webm']
const BY_EXTENSION: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }

/** Some phones and Windows browsers leave file.type empty. */
const contentTypeOf = (file: File) =>
  TYPES.includes(file.type) ? file.type : file.type ? null : BY_EXTENSION[file.name.split('.').pop()?.toLowerCase() ?? ''] ?? null

/** Length in seconds, or null when this browser cannot read the format. */
function readDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    const finish = (seconds: number | null) => {
      clearTimeout(timer)
      URL.revokeObjectURL(url)
      resolve(seconds)
    }
    const timer = setTimeout(() => finish(null), 5000)
    video.preload = 'metadata'
    video.onloadedmetadata = () => finish(Number.isFinite(video.duration) ? video.duration : null)
    video.onerror = () => finish(null)
    video.src = url
  })
}

interface Picked {
  file: File
  contentType: string
  seconds: number | null
}

export default function UploadStep({
  config,
  onUploaded,
}: {
  config: ApiConfig
  onUploaded: (clipId: string, fileName: string) => void
}) {
  const [picked, setPicked] = useState<Picked | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [checking, setChecking] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => () => abort.current?.abort(), [])

  const pick = async (file: File) => {
    setError(null)
    setPicked(null)
    const contentType = contentTypeOf(file)
    if (!contentType) return setError('That file type is not supported. Choose an MP4, MOV or WebM video.')
    if (file.size === 0) return setError('That file is empty. Choose another clip.')
    if (file.size > config.maxClipBytes) {
      return setError(
        `That clip is ${formatSize(file.size)}. The limit is ${formatSize(config.maxClipBytes)}. Trim it or export it at a lower quality.`
      )
    }
    setChecking(true)
    const seconds = await readDuration(file)
    setChecking(false)
    // The server allows the same half second, because players round clip lengths.
    if (seconds !== null && seconds > config.maxClipSeconds + 0.5) {
      return setError(
        `That clip is ${Math.ceil(seconds)} seconds long. The limit is ${config.maxClipSeconds} seconds. Trim it to the moment that matters.`
      )
    }
    setPicked({ file, contentType, seconds })
  }

  const upload = async () => {
    if (!picked) return
    if (!agreed) return setError('Tick the box to confirm you are 18 or older, filmed this clip yourself and agree to the analysis.')
    setError(null)
    setProgress(0)
    const controller = new AbortController()
    abort.current = controller
    try {
      // Shrinking here makes scoring take seconds instead of minutes. If this
      // browser cannot, the original goes up and the server converts it.
      setPreparing(true)
      const small = await shrinkClip(picked.file, { onProgress: setProgress, signal: controller.signal })
      setPreparing(false)
      setProgress(0)
      const body = small ?? picked.file
      const { clipId, upload: target } = await createUpload(small ? 'video/mp4' : picked.contentType, body.size)
      await putFile(target, body, setProgress, controller.signal)
      onUploaded(clipId, picked.file.name)
    } catch (err) {
      if (!controller.signal.aborted) setError(errorText(err))
      setPreparing(false)
      setProgress(null)
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) pick(file)
  }

  const percentDone = Math.round((progress ?? 0) * 100)

  return (
    <Panel>
      <StepHeader title="Upload your clip" step={2} />

      <input
        ref={input}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,.mp4,.m4v,.mov,.webm"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0]
          // Clearing the value lets the same file be picked again after an error.
          e.target.value = ''
          if (file) pick(file)
        }}
      />

      {picked ? (
        <div className="flex items-center gap-3 rounded-xl border border-cyan/25 bg-cyan/5 p-4">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-white">{picked.file.name}</p>
            <p className="text-soft">
              {formatSize(picked.file.size)}
              {picked.seconds !== null
                ? `, ${Math.max(1, Math.round(picked.seconds))} seconds`
                : '. This browser cannot read its length, so the server will check it.'}
            </p>
          </div>
          {progress === null && (
            <button
              type="button"
              className="min-h-11 shrink-0 px-2 text-cyan underline underline-offset-4"
              onClick={() => input.current?.click()}
            >
              Change
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDrop={onDrop}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          disabled={checking}
          className={`flex flex-col items-center gap-4 rounded-xl border border-dashed px-4 py-9 transition ${
            dragging ? 'border-cyan bg-cyan/10' : 'border-cyan/45 hover:border-cyan hover:bg-cyan/5'
          }`}
        >
          <span className="flex h-14 w-14 items-center justify-center rounded-xl border border-cyan/25 bg-cyan/5">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path
                d="M12 16V5m0 0L7.5 9.5M12 5l4.5 4.5M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"
                stroke="#22d3ee"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="text-lg font-medium text-white">{checking ? 'Checking the clip...' : 'Choose a video clip'}</span>
          <span className="text-soft">
            MP4, MOV or WebM. Up to {config.maxClipSeconds} seconds and {formatSize(config.maxClipBytes)}.
          </span>
        </button>
      )}

      <div aria-live="polite">{error && <Notice tone="error">{error}</Notice>}</div>

      {progress !== null ? (
        <div className="flex flex-col gap-3">
          <div className="flex justify-between text-soft">
            <span>{preparing ? 'Preparing the clip on this device' : percentDone < 100 ? 'Uploading' : 'Finishing the upload'}</span>
            <span className="tabular-nums text-cyan">{percentDone}%</span>
          </div>
          <div
            role="progressbar"
            aria-label={preparing ? 'Preparing progress' : 'Upload progress'}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percentDone}
            className="h-2 overflow-hidden rounded-full bg-white/10"
          >
            <div className="h-full rounded-full bg-cyan transition-[width]" style={{ width: `${percentDone}%` }} />
          </div>
          <p className="text-soft">Keep this page open until the upload finishes.</p>
          <Button variant="secondary" onClick={() => abort.current?.abort()}>
            Cancel upload
          </Button>
        </div>
      ) : (
        <>
          <div>
            <h2 className="mb-2 font-semibold text-white">Before you upload</h2>
            <ul className="list-disc space-y-1.5 pl-5 leading-relaxed text-soft marker:text-cyan">
              <li>Only upload footage you filmed yourself. We check for copies of earlier clips and do not pay them.</li>
              <li>Avoid filming people who can be recognised, unless they have agreed.</li>
              <li>Your video is sent to Google Gemini and TwelveLabs for analysis.</li>
              <li>The video stays private and is deleted after {config.retentionDays} days.</li>
            </ul>
          </div>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-white/20 p-4 leading-relaxed text-white">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-1 h-5 w-5 shrink-0 accent-cyan"
            />
            I am 18 or older, I filmed this clip myself, and I agree to it being analysed by Google Gemini and TwelveLabs.
          </label>
          <Button onClick={upload} disabled={!picked}>
            Upload clip
          </Button>
        </>
      )}
    </Panel>
  )
}
