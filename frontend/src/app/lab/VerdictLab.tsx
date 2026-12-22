'use client'
// Every row of the verdict table (OVERHAUL.md section 5.4), drawn at a phone's
// width and a desktop's, side by side. The verdict sizes itself from its own
// width, so both are the real thing.
import '@/block/app.css'
import '@/block/verdict.css'
import { useState } from 'react'
import dynamic from 'next/dynamic'
import { Chewing, type ChewStep } from '@/block/Chewing'
import { DEFAULT_CONFIG } from '@/block/defaults'
import { HashFace, StillFace } from '@/block/Face'
import { sampleClip, SAMPLE_NAMES, type SampleName } from '@/block/samples'
import { Verdict } from '@/block/Verdict'
import { useEntry } from '@/session/entry'
import { Glitch } from '@/ui/Glitch'

const EntrySheet = dynamic(() => import('@/block/EntrySheet'), { ssr: false })

const ROWS: { name: SampleName; label: string }[] = [
  { name: 'scored-rare', label: 'scored, 6.0 or more (Rare)' },
  { name: 'scored-uncommon', label: 'scored (Uncommon)' },
  { name: 'scored-extreme', label: 'scored (Extreme)' },
  { name: 'scored-once', label: 'scored (Once in a lifetime)' },
  { name: 'scored-paid', label: 'scored, already claimed' },
  { name: 'scored-common', label: 'scored, below 6.0' },
  { name: 'review-conflict', label: 'needs_review, judges disagree' },
  { name: 'review-single', label: 'needs_review, one judge missing' },
  { name: 'rejected', label: 'rejected' },
  { name: 'duplicate', label: 'duplicate' },
  { name: 'duplicate-source', label: 'duplicate, cut from a video already fed in' },
  { name: 'unscorable', label: 'unscorable' },
  { name: 'error', label: 'error' },
  { name: 'awaiting-upload', label: 'awaiting_upload' },
]

const CHEW: ChewStep[] = ['uploading', 'reading_frames', 'hunting_copies', 'weighing_odds']

const nothing = () => {}

function Row({ name, label }: { name: SampleName; label: string }) {
  const clip = sampleClip(name)
  const face = clip.stillUrl ? <StillFace src={clip.stillUrl} sha256={clip.sha256} /> : <HashFace sha256={clip.sha256} />
  const draw = (size: 'phone' | 'desk') => (
    <div className={`vlab__frame vlab__frame--${size}`}>
      <Verdict clip={clip} config={DEFAULT_CONFIG} face={face} preview onAnother={nothing} onRetry={nothing} onResume={nothing} />
    </div>
  )
  return (
    <section className="vlab__row" id={`v-${name}`}>
      <h3 className="r-data">{label}</h3>
      <div className="vlab__pair">
        {draw('phone')}
        {draw('desk')}
      </div>
    </section>
  )
}

export default function VerdictLab() {
  const [row, setRow] = useState<SampleName | 'all'>('scored-rare')
  const [chew, setChew] = useState(2)
  const asked = useEntry((s) => s.entry !== null)
  const rows = row === 'all' ? ROWS : ROWS.filter((r) => r.name === row)

  return (
    <section className="vlab">
      <Glitch text="The verdicts" />
      <label className="vlab__pick r-data">
        State
        <select value={row} onChange={(e) => setRow(e.target.value as SampleName | 'all')}>
          <option value="all">All of them</option>
          {ROWS.map((r) => (
            <option key={r.name} value={r.name}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      {rows.map((r) => (
        <Row key={r.name} {...r} />
      ))}

      <section className="vlab__row">
        <h3 className="r-data">processing: {CHEW[chew]}</h3>
        <label className="vlab__pick r-data">
          Stage
          <select value={chew} onChange={(e) => setChew(Number(e.target.value))}>
            {CHEW.map((stage, i) => (
              <option key={stage} value={i}>
                {stage}
              </option>
            ))}
          </select>
        </label>
        <div className="vlab__frame vlab__frame--phone">
          <Chewing
            key={chew}
            step={CHEW[chew]}
            sent={34 * 1024 * 1024}
            total={52 * 1024 * 1024}
            face={<StillFace src="/examples/rocket-landing.jpg" sha256={null} />}
            sha256={sampleClip('processing').sha256}
            clipId={chew > 0 ? 'mock-processing' : null}
            onCancel={nothing}
          />
        </div>
      </section>
      <p className="r-data vlab__note">Made-up clips ({SAMPLE_NAMES.length} samples). Nothing here is a real result.</p>
      {asked && <EntrySheet />}
    </section>
  )
}
