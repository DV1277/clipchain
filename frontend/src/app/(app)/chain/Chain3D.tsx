'use client'
// Your clips as the chain from the landing page, flown through by scrolling.
import { useEffect, useRef, useState } from 'react'
import type { ChainClip } from '@shared/account.ts'
import { Stage } from '@/stage/Stage'
import type { Block } from '@/stage/examples'
import { hashColors } from '@/block/hash'
import { Button } from '@/ui/Button'
import { blockTitle, statusOf, stillOf } from './ChainBlock'

const MOST = 24

/** The pattern drawn from the file's fingerprint, for a clip with no still frame. */
function pattern(sha256: string | null) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')!
  hashColors(sha256).forEach((color, i) => {
    ctx.fillStyle = color
    ctx.fillRect((i % 8) * 32 + 1, Math.floor(i / 8) * 32 + 1, 30, 30)
  })
  return canvas.toDataURL()
}

export default function Chain3D({ clips, onBack }: { clips: ChainClip[]; onBack: () => void }) {
  const [blocks, setBlocks] = useState<Block[] | null>(null)
  const [at, setAt] = useState(0)
  const [shown] = useState(() => clips.slice(0, MOST))
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus({ preventScroll: true }), [])

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
    let gone = false
    const urls: string[] = []
    // Frames are fetched first: a texture that cannot load would be a black face.
    void Promise.all(
      shown.map(async (clip): Promise<Block> => {
        const src = stillOf(clip)
        const frame = src ? await fetch(src).then((r) => (r.ok ? r.blob() : null), () => null) : null
        let image: string
        if (frame) urls.push((image = URL.createObjectURL(frame)))
        else image = pattern(clip.sha256)
        return {
          title: blockTitle(clip),
          image,
          score: clip.score ?? 0,
          amount: String(clip.claim?.sol ?? clip.payout?.sol ?? 0),
          paid: clip.claim?.status === 'confirmed',
          sha256: clip.sha256 ?? '',
          credit: '',
        }
      }),
    ).then((next) => !gone && setBlocks(next))
    return () => {
      gone = true
      urls.forEach(URL.revokeObjectURL)
    }
  }, [shown])

  const clip = shown[at]
  return (
    <div className="c3d">
      {blocks && (
        <Stage
          title={{ wide: ['YOUR CHAIN'], narrow: ['YOUR', 'CHAIN'] }}
          chainId="chain3d"
          blocks={blocks}
          onBlock={setAt}
          fallback={<p className="c3d__flat">This browser can’t draw in 3D. Your blocks are all in the list.</p>}
        />
      )}
      <div className="c3d__back">
        <Button small variant="second" onClick={onBack}>
          Back to the list
        </Button>
      </div>
      <h1 className="r-vh" tabIndex={-1} ref={heading}>
        Your chain in 3D
      </h1>
      <div className="c3d__intro">
        <p className="r-data">{blocks ? 'Scroll to pull the chain through.' : 'Fetching your frames'}</p>
      </div>
      <section id="chain3d" className="c3d__track" style={{ height: `${shown.length * 60 + 100}svh` }}>
        {clip && (
          <p className="c3d__caption r-data">
            <a href={`/clip/${clip.id}`}>{blockTitle(clip)}</a>
            <span>
              {clip.score === null ? '' : `${clip.score.toFixed(1)}, `}
              {statusOf(clip).words}
            </span>
          </p>
        )}
      </section>
      {clips.length > MOST && <p className="c3d__more">The newest {MOST} are here. All of them are in the list.</p>}
      <ul className="r-vh">
        {shown.map((c) => (
          <li key={c.id}>
            <a href={`/clip/${c.id}`}>
              {blockTitle(c)}. {c.score === null ? '' : `Score ${c.score.toFixed(1)}. `}
              {statusOf(c).words}
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}
