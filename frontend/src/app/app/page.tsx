'use client'
import { useState } from 'react'
import { useWallet } from '@solana/wallet-adapter-react'
import { ApiError, Clip, processClip } from '@/lib/api'
import { useClip, useConfig } from '@/lib/hooks'
import AppHeader from '@/components/AppHeader'
import { Button, Notice, Panel, Spinner, TOTAL_STEPS } from '@/components/ui'
import WalletStep from '@/components/steps/WalletStep'
import UploadStep from '@/components/steps/UploadStep'
import DetailsStep, { Details } from '@/components/steps/DetailsStep'
import PipelineStep from '@/components/steps/PipelineStep'
import ClipResult from '@/components/receipt/ClipResult'

type Mode = 'wallet' | 'demo'

export default function AppPage() {
  const { publicKey } = useWallet()
  const { config, failed, retry } = useConfig()
  const [mode, setMode] = useState<Mode | null>(null)
  const [upload, setUpload] = useState<{ clipId: string; fileName: string } | null>(null)
  // Set once the server has accepted the clip for scoring.
  const [submitted, setSubmitted] = useState<{ clipId: string; by: string | null } | null>(null)
  const { clip, error, refresh, setClip } = useClip(submitted?.clipId ?? null)

  const submit = async (details: Details) => {
    if (!upload) return
    const by = mode === 'demo' ? null : publicKey?.toBase58()
    // Never turn a wallet submission into an unpaid demo without saying so.
    if (by === undefined) throw new ApiError('no_wallet', 'Your wallet disconnected. Connect it again.', 0)
    let started: Clip | null = null
    try {
      started = await processClip(upload.clipId, { ...details, walletAddress: by, rightsConfirmed: true })
    } catch (err) {
      // An earlier try got through but its answer was lost. Follow that clip.
      if (!(err instanceof ApiError && err.code === 'already_submitted')) throw err
    }
    setSubmitted({ clipId: upload.clipId, by })
    if (started) setClip(started)
  }

  const reset = () => {
    setUpload(null)
    setSubmitted(null)
    window.scrollTo({ top: 0 })
  }

  // The step follows from what has happened, so the two can never disagree. A
  // wallet that disconnects before submitting leads back to the wallet step.
  const ready = mode === 'demo' || (mode === 'wallet' && !!publicKey)
  const step = submitted ? (clip && clip.status !== 'processing' ? 5 : 4) : !ready ? 1 : !upload ? 2 : 3

  let content
  if (step === 1) {
    content = <WalletStep onWallet={() => setMode('wallet')} onDemo={() => setMode('demo')} />
  } else if (!config && step < 4) {
    content = (
      <Panel>
        {failed ? (
          <>
            <Notice tone="error" title="The Clipchain server is not answering">
              Clips cannot be uploaded until it is back. Check your connection, then try again.
            </Notice>
            <Button onClick={retry}>Try again</Button>
          </>
        ) : (
          <p role="status" className="flex items-center gap-3 text-soft">
            <Spinner /> Loading the upload rules
          </p>
        )}
      </Panel>
    )
  } else if (step === 2) {
    content = <UploadStep config={config!} onUploaded={(clipId, fileName) => setUpload({ clipId, fileName })} />
  } else if (step === 3) {
    content = (
      <DetailsStep
        fileName={upload!.fileName}
        categories={config!.categories}
        onSubmit={submit}
        onBack={() => setUpload(null)}
      />
    )
  } else if (!clip) {
    content = (
      <Panel>
        <p role="status" className="flex items-center gap-3 text-soft">
          <Spinner /> Starting
        </p>
      </Panel>
    )
  } else if (step === 4) {
    content = <PipelineStep clip={clip} offline={!!error} step={4} />
  } else {
    content = (
      <ClipResult
        clip={clip}
        config={config}
        step={5}
        submittedBy={submitted!.by}
        onClaim={(claim) => setClip({ ...clip, claim })}
        onStale={refresh}
        footer={<Button onClick={reset}>Submit another clip</Button>}
      />
    )
  }

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader demo={mode === 'demo'} balanceKey={clip?.claim?.status}>
        <div className="h-0.5 bg-cyan/10" aria-hidden>
          <div
            className="h-full bg-cyan shadow-[0_0_6px_rgba(34,211,238,0.5)] transition-[width] duration-500"
            style={{ width: `${(step / TOTAL_STEPS) * 100}%` }}
          />
        </div>
      </AppHeader>
      <main className="flex flex-1 justify-center px-3 py-6 sm:px-6 sm:py-10">
        <div className={`w-full ${step === 5 ? 'max-w-2xl' : 'max-w-xl'}`}>{content}</div>
      </main>
    </div>
  )
}
