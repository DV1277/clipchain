'use client'
// What must survive a closed tab: an upload that has not finished, and a clip
// whose verdict has not been seen. Kept in IndexedDB. The video itself is kept
// beside it under its own key, so progress updates do not rewrite it.
import { createStore, del, get, set as put } from 'idb-keyval'
import { create } from 'zustand'
import { persist, type PersistStorage } from 'zustand/middleware'
import type { VideoType } from '@shared/flow.ts'

export interface Trim {
  start: number
  end: number
}

export interface Job {
  clipId: string
  name: string
  size: number
  type: VideoType
  partSize: number
  partCount: number
  /** Part numbers the server is known to hold. */
  done: number[]
  /** For the server to cut, when the browser could not. */
  serverTrim: Trim | null
  /** Names the video that was picked (sourceKey.ts). Sent with the request to score. */
  sourceKey: string | null
  /** Every part is up; only the request to score it is left. */
  uploaded: boolean
}

interface Queue {
  job: Job | null
  watching: string | null
  hydrated: boolean
}

let db: ReturnType<typeof createStore> | null = null
const idb = () => (db ??= createStore('clipchain', 'upload'))

type Saved = Pick<Queue, 'job' | 'watching'>

// IndexedDB can be blocked (some private windows). Forgetting is then the only
// cost: the upload still works, it just cannot be resumed after a reload.
const storage: PersistStorage<Saved> = {
  getItem: async (name) => (await get(name, idb()).catch(() => null)) ?? null,
  setItem: async (name, value) => {
    await put(name, value, idb()).catch(() => {})
  },
  removeItem: async (name) => {
    await del(name, idb()).catch(() => {})
  },
}

export const useQueue = create<Queue>()(
  persist((): Queue => ({ job: null, watching: null, hydrated: false }), {
    name: 'queue',
    storage,
    partialize: ({ job, watching }) => ({ job, watching }),
    skipHydration: true,
  }),
)

let hydrating: Promise<void> | null = null

export function hydrateQueue(): Promise<void> {
  hydrating ??= (async () => {
    try {
      await useQueue.persist.rehydrate()
    } catch {
      // Storage is blocked. Start empty.
    }
    useQueue.setState({ hydrated: true })
  })()
  return hydrating
}

/** The bytes of the last clip fed in from this device. */
export interface KeptClip {
  clipId: string
  blob: Blob
  name: string
  /** The part of these bytes that was scored; null when all of them were. */
  trim: Trim | null
  sourceKey: string | null
}

let kept: KeptClip | null = null

export async function keepClip(clip: KeptClip) {
  kept = clip
  await put('clip', clip, idb()).catch(() => {})
}

/** Without waiting: what this tab already holds. */
export const peekKept = (clipId: string) => (kept?.clipId === clipId ? kept : null)

export async function keptClip(clipId: string): Promise<KeptClip | null> {
  if (kept?.clipId !== clipId) kept = (await get<KeptClip>('clip', idb()).catch(() => undefined)) ?? kept
  return kept?.clipId === clipId ? kept : null
}

export async function forgetClip() {
  kept = null
  await del('clip', idb()).catch(() => {})
}
