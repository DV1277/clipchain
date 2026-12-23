import type { Metadata } from 'next'
import { Suspense } from 'react'
import { ScoreFlow } from '@/score/ScoreFlow'
import { ScoreShell } from '@/score/ScoreShell'
import '@/score/score.css'

export const metadata: Metadata = {
  title: 'Feed the machine | Clipchain',
  description: 'Drop a video you filmed. The machine scores how rare it is. Rare ones pay a bounty in test SOL.',
}

export default function ScorePage() {
  return (
    <Suspense fallback={<ScoreShell />}>
      <ScoreFlow />
    </Suspense>
  )
}
