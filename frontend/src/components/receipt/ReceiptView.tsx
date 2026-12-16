'use client'
import Link from 'next/link'
import { useClip, useConfig } from '@/lib/hooks'
import AppHeader from '@/components/AppHeader'
import PipelineStep from '@/components/steps/PipelineStep'
import { Button, Notice, Panel, Spinner, StepHeader, buttonStyle } from '@/components/ui'
import ClipResult from './ClipResult'

const startLink = (
  <Link href="/app" className={buttonStyle.primary}>
    Score your own clip
  </Link>
)

export default function ReceiptView({ id }: { id: string }) {
  const { config } = useConfig()
  const { clip, error, refresh, setClip } = useClip(id)

  let content
  if (!clip && error && (error.status === 404 || error.status === 400)) {
    content = (
      <Panel>
        <StepHeader title="No receipt here" />
        <p className="text-soft">There is no clip at this link. Check that the whole address was copied.</p>
        {startLink}
      </Panel>
    )
  } else if (!clip && error) {
    content = (
      <Panel>
        <StepHeader title="Receipt not loaded" />
        <Notice tone="error">{error.message}</Notice>
        <Button onClick={refresh}>Try again</Button>
      </Panel>
    )
  } else if (!clip) {
    content = (
      <Panel>
        <p role="status" className="flex items-center gap-3 text-soft">
          <Spinner /> Loading the receipt
        </p>
      </Panel>
    )
  } else if (clip.status === 'processing') {
    content = <PipelineStep clip={clip} offline={!!error} />
  } else {
    content = (
      <ClipResult
        clip={clip}
        config={config}
        onClaim={(claim) => setClip({ ...clip, claim })}
        onStale={refresh}
        footer={startLink}
      />
    )
  }

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader balanceKey={clip?.claim?.status} demo={clip?.demo} />
      <main className="flex flex-1 justify-center px-3 py-6 sm:px-6 sm:py-10">
        <div className="w-full max-w-2xl">{content}</div>
      </main>
    </div>
  )
}
