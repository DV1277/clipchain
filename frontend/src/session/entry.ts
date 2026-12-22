// The doors that need an account. Screens call these and nothing else; the
// shell (src/block/AppShell.tsx) loads the sheet that was asked for. No wallet
// code belongs here: it arrives with the sign-in and claim sheets.
import { create } from 'zustand'
import type { FlowClip } from '@shared/flow.ts'

/** Why the sign-in sheet opened. It picks the title. */
export type SignInReason = 'lock' | 'claim' | 'signin'

export interface SignInAsk {
  reason: SignInReason
  /** Runs once the person is signed in. */
  onDone?: () => void
  /** Go straight to the passkey offer: the sign-in itself already happened. */
  passkey?: boolean
  key: number
}

interface Sheets {
  signIn: SignInAsk | null
  signInOpen: boolean
  claim: { clipId: string; key: number } | null
  claimOpen: boolean
}

export const useSheets = create<Sheets>()(() => ({ signIn: null, signInOpen: false, claim: null, claimOpen: false }))

let key = 0

export const openSignIn = (reason: SignInReason = 'signin', extra: Pick<SignInAsk, 'onDone' | 'passkey'> = {}) =>
  useSheets.setState({ signIn: { reason, ...extra, key: ++key }, signInOpen: true, claimOpen: false })
export const closeSignIn = () => useSheets.setState({ signInOpen: false })

export const openClaim = (clip: { id: string }) => useSheets.setState({ claim: { clipId: clip.id, key: ++key }, claimOpen: true })
export const closeClaim = () => useSheets.setState({ claimOpen: false })

// "Tell me when it's decided" still opens the plain sheet in
// src/block/EntrySheet.tsx. Notifications replace it.
export interface Entry {
  kind: 'claim' | 'chain' | 'notify'
  clip: FlowClip
}

export const useEntry = create<{ entry: Entry | null; open: boolean }>()(() => ({ entry: null, open: false }))

export const openNotify = (clip: FlowClip) => useEntry.setState({ entry: { kind: 'notify', clip }, open: true })

export const closeEntry = () => useEntry.setState({ open: false })
