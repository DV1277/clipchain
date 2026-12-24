// The share picture: score, level and the pattern made from the file's hash.
// Never the video or a frame from it.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImageResponse } from 'next/og'
import { DEFAULT_CONFIG } from '@/block/defaults'
import { hashColors } from '@/block/hash'
import { fetchConfig, fetchPublicClip } from '@/block/server'
import { verdictOf, type Tone } from '@/block/copy'

export const alt = 'A block on Clipchain: the score, the level and a pattern made from the file’s fingerprint'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

const FLOOD: Partial<Record<Tone, [string, string]>> = {
  common: ['#23232d', '#e9fff4'],
  uncommon: ['#3a2a63', '#ffffff'],
  rare: ['#9945ff', '#030305'],
  extreme: ['#14f195', '#030305'],
  once: ['#c9c9d4', '#030305'],
}

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [{ clip }, config, font] = await Promise.all([
    fetchPublicClip(id),
    fetchConfig(),
    readFile(join(process.cwd(), 'src/block/fonts/StalinistOne-Regular.ttf')),
  ])
  const verdict = clip && verdictOf(clip, config ?? DEFAULT_CONFIG)
  const [bg, fg] = (verdict && FLOOD[verdict.tone]) || ['#030305', '#e9fff4']
  const colors = hashColors(clip?.sha256 ?? null)
  const big = verdict?.big ?? (clip ? 'Chewing' : 'Proof of rare')

  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: '100%', height: '100%', background: bg, color: fg, fontFamily: 'Stalinist' }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', flex: 1, padding: '64px 56px' }}>
          <div style={{ display: 'flex', fontSize: 30 }}>CLIPCHAIN</div>
          {verdict?.score ? (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', fontSize: verdict.score.length > 3 ? 160 : 210, lineHeight: 0.9, letterSpacing: -14 }}>{verdict.score}</div>
              <div style={{ display: 'flex', fontSize: big.length > 10 ? 40 : 64, marginTop: 28 }}>{big.toUpperCase()}</div>
            </div>
          ) : (
            <div style={{ display: 'flex', fontSize: 72, lineHeight: 1.1 }}>{big.toUpperCase()}</div>
          )}
          <div style={{ display: 'flex', fontSize: 20 }}>PROOF OF RARE</div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', width: 480, height: 630, background: '#030305', padding: 32, alignContent: 'flex-start' }}>
          {colors.map((color, i) => (
            <div key={i} style={{ display: 'flex', width: 46, height: 63, margin: '3px 3px', background: color }} />
          ))}
        </div>
      </div>
    ),
    { ...size, fonts: [{ name: 'Stalinist', data: font, weight: 400, style: 'normal' }] },
  )
}
