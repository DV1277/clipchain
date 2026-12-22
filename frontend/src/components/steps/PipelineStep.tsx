'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Clip, StageName, StageState } from '@/lib/api'
import { Notice, Panel, StepHeader } from '@/components/ui'
import CopyLink from '@/components/CopyLink'

const STAGES: { key: StageName; label: string; detail: string }[] = [
  { key: 'storage', label: 'File check', detail: 'Confirms the upload arrived and is a video' },
  { key: 'fingerprint', label: 'Duplicate check', detail: 'Compares it with earlier clips' },
  { key: 'twelvelabs', label: 'TwelveLabs', detail: 'Watches the clip and names the event' },
  { key: 'gemini', label: 'Google Gemini', detail: 'Does the same, without seeing the other answer' },
  { key: 'scoring', label: 'Score', detail: 'Compares both answers and works out the score' },
]

const STATE: Record<StageState, { label: string; color: string }> = {
  pending: { label: 'Waiting', color: 'text-mute' },
  running: { label: 'Working', color: 'text-cyan' },
  done: { label: 'Done', color: 'text-lime' },
  error: { label: 'Failed', color: 'text-danger' },
  skipped: { label: 'Skipped', color: 'text-mute' },
}

function StageIcon({ state }: { state: StageState }) {
  const box = 'flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border'
  if (state === 'running') return <span className="h-8 w-8 shrink-0 animate-spin rounded-full border-2 border-cyan border-t-transparent" />
  if (state === 'done')
    return (
      <span className={`${box} border-lime/50 bg-lime/15`}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M2.5 7L5.5 10L11.5 4" stroke="#86c74a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    )
  if (state === 'error')
    return (
      <span className={`${box} border-danger/50 bg-danger/10`}>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
          <path d="M2 2l6 6M8 2l-6 6" stroke="#fca5a5" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </span>
    )
  return <span className={`${box} border-white/20`} />
}

export default function PipelineStep({ clip, offline, step }: { clip: Clip; offline: boolean; step?: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  // Counted from when this page opened the clip, because server and phone clocks differ.
  const [openedAt] = useState(() => Date.now())
  const waited = Math.max(0, Math.floor((now - openedAt) / 1000))

  const running = STAGES.filter((s) => clip.stages[s.key] === 'running').map((s) => s.label)

  return (
    <Panel>
      <StepHeader title="Scoring your clip" step={step} />
      <p className="sr-only" aria-live="polite">
        {running.length ? `Now working: ${running.join(', ')}` : ''}
      </p>

      <ol className="flex flex-col">
        {STAGES.map((stage, i) => {
          const state = clip.stages[stage.key] ?? 'pending'
          return (
            <li key={stage.key} className="relative flex gap-4 pb-6 last:pb-0">
              {i < STAGES.length - 1 && (
                <span
                  aria-hidden
                  className={`absolute bottom-0 left-4 top-8 w-px ${state === 'done' ? 'bg-lime/50' : 'bg-white/15'}`}
                />
              )}
              <StageIcon state={state} />
              <div className="flex-1">
                <p className="font-semibold text-white">{stage.label}</p>
                <p className="text-soft">
                  {stage.key === 'fingerprint' && clip.demo ? 'Reads the file. Demo clips are not compared' : stage.detail}
                </p>
              </div>
              <span className={`pt-0.5 text-sm font-medium ${STATE[state].color}`}>{STATE[state].label}</span>
            </li>
          )
        })}
      </ol>

      {offline && <Notice tone="warn">Lost contact with the server. Still trying. Your clip keeps processing there.</Notice>}

      <Notice title={`${waited} ${waited === 1 ? 'second' : 'seconds'} on this page so far`}>
        <p>
          This can take a few minutes. You do not have to wait: your result will be on{' '}
          <Link href={`/clip/${clip.id}`} className="text-cyan underline underline-offset-4">
            its receipt page
          </Link>
          . Save the link, because we have no way to contact you.
        </p>
        <div className="mt-3">
          <CopyLink clipId={clip.id} />
        </div>
      </Notice>
    </Panel>
  )
}
