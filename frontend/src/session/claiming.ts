'use client'
// Claims this tab has sent. Kept outside React so closing the sheet does not
// lose track: the clip on the server says whether it is pending or paid.
import type { QueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import type { FlowClip } from '@shared/flow.ts'
import { ApiError } from '@/score/api'
import { claimClip } from './api'
import { wordsFor } from './words'

export interface Attempt {
  startedAt: number
  /** 'refused': the server said no. 'unknown': the answer never came. */
  state: 'sending' | 'refused' | 'unknown' | 'answered'
  words?: string
}

export const useAttempts = create<Record<string, Attempt>>()(() => ({}))

export async function sendClaim(client: QueryClient, clipId: string, walletAddress: string) {
  if (useAttempts.getState()[clipId]?.state === 'sending') return
  const startedAt = Date.now()
  const set = (attempt: Attempt) => useAttempts.setState({ [clipId]: attempt })
  set({ startedAt, state: 'sending' })
  try {
    const { claim } = await claimClip(clipId, walletAddress)
    client.setQueryData<FlowClip>(['clip', clipId], (clip) => clip && { ...clip, claim })
    set({ startedAt, state: 'answered' })
  } catch (err) {
    // A dropped connection or a proxy that gave up says nothing about the
    // transfer. Only the clip can tell.
    const unknown = err instanceof ApiError && err.code !== 'payout_unavailable' && (err.status === 0 || err.status >= 500)
    set(unknown ? { startedAt, state: 'unknown' } : { startedAt, state: 'refused', words: wordsFor(err) })
  } finally {
    void client.invalidateQueries({ queryKey: ['clip', clipId] })
    void client.invalidateQueries({ queryKey: ['chain'] })
  }
}
