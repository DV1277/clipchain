'use client'
// Adding a wallet to the account: its signature proves it. A wallet with its
// own clips is only joined after the person says yes.
import { ReactNode, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { JoinPrompt, type Join } from './JoinPrompt'
import { addWalletToAccount, prepareNonce, wasCancelled } from './walletActions'
import { OtherWallet, WalletList } from './WalletList'
import { useWallets, type FoundWallet } from './wallet/useWallets'
import { CANCELLED, wordsFor } from './words'

interface Props {
  onAdded: (address: string) => void
  /** Shown instead of the list when this browser has no wallet. */
  none?: (wallets: FoundWallet[]) => ReactNode
}

export function AddWallets({ onAdded, none }: Props) {
  const client = useQueryClient()
  const wallets = useWallets()
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null)
  const [join, setJoin] = useState<(Join & { address: string }) | null>(null)

  useEffect(() => {
    if (wallets?.length) void prepareNonce('add-wallet').catch(() => {})
  }, [wallets])

  const added = async (address: string) => {
    await client.invalidateQueries()
    onAdded(address)
  }

  const pick = async (wallet: FoundWallet) => {
    setBusy(wallet.name)
    setNote(null)
    try {
      const { address, result } = await addWalletToAccount(wallet.handle)
      if (result.status === 'join_needed') setJoin({ ...result, address })
      else await added(address)
    } catch (err) {
      setNote((await wasCancelled(err)) ? { text: CANCELLED, bad: false } : { text: wordsFor(err), bad: true })
    }
    setBusy(null)
  }

  if (join) return <JoinPrompt join={join} onJoined={() => void added(join.address)} onKeep={() => setJoin(null)} />

  const empty = wallets !== null && wallets.length === 0
  return (
    <div className="stack">
      <div role="status">{note && <p className={note.bad ? 'note note--bad' : 'note'}>{note.text}</p>}</div>
      {empty && none ? none(wallets) : <WalletList wallets={wallets} busy={busy} locked={Boolean(busy)} onPick={pick} />}
      {!empty && <OtherWallet />}
    </div>
  )
}
