'use client'
// A clip fed in with no signal: everything needed to send it later, kept on the
// device. One at a time, like the upload itself (score/store.ts).
import { createStore, del, get, set } from 'idb-keyval'
import { create } from 'zustand'
import type { VideoType } from '@shared/flow.ts'
import type { Trim } from '@/score/store'
import { holding, WAITING_DB } from './waitingDb'

export interface Waiting {
  blob: Blob
  name: string
  type: VideoType
  /** For the server to cut, when the browser could not. */
  serverTrim: Trim | null
  /** Length of the part that will be scored, in seconds. */
  duration: number | null
  sourceKey: string | null
}

export const useWaiting = create<{ clip: Waiting | null }>()(() => ({ clip: null }))

let db: ReturnType<typeof createStore> | null = null
const idb = () => (db ??= createStore(WAITING_DB, 'clip'))

export async function peekWaiting(): Promise<Waiting | null> {
  const clip = (await get<Waiting>('clip', idb()).catch(() => useWaiting.getState().clip)) ?? null
  useWaiting.setState({ clip })
  return clip
}

export async function keepWaiting(clip: Waiting) {
  holding()
  useWaiting.setState({ clip })
  // Blocked storage (some private windows): it waits only while the page is open.
  await set('clip', clip, idb()).catch(() => {})
}

export async function dropWaiting() {
  useWaiting.setState({ clip: null })
  await del('clip', idb()).catch(() => {})
}
