// The doors that need an account. Accounts and claiming arrive with a later
// phase, so for now each one opens a sheet that says so plainly
// (src/block/EntrySheet.tsx). Screens call these and nothing else, so sign-in
// can be wired in here without touching them. No wallet code belongs above
// this line until then.
import { create } from 'zustand'
import type { FlowClip } from '@shared/flow.ts'

export interface Entry {
  kind: 'claim' | 'chain' | 'notify'
  clip: FlowClip
}

export const useEntry = create<{ entry: Entry | null; open: boolean }>()(() => ({ entry: null, open: false }))

const show = (kind: Entry['kind']) => (clip: FlowClip) => useEntry.setState({ entry: { kind, clip }, open: true })

export const openClaim = show('claim')
export const openChain = show('chain')
export const openNotify = show('notify')

export const closeEntry = () => useEntry.setState({ open: false })
