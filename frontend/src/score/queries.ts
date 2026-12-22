'use client'
import { useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ApiConfig } from '@shared/api.ts'
import type { FlowClip } from '@shared/flow.ts'
import { DEFAULT_CONFIG } from '@/block/defaults'
import { ApiError, getClip, getConfig } from './api'

export function useConfig(initial?: ApiConfig | null) {
  const { data } = useQuery({ queryKey: ['config'], queryFn: getConfig, initialData: initial ?? undefined, staleTime: 5 * 60_000 })
  return data ?? DEFAULT_CONFIG
}

export const isGone = (err: unknown) => err instanceof ApiError && (err.code === 'not_found' || err.code === 'invalid_id')

/**
 * One clip, polled while the machine works: every 1.5 seconds, every 5 after a
 * minute. TanStack Query stops the interval while the tab is hidden.
 */
export function useClip(clipId: string, initial?: FlowClip | null) {
  const since = useRef<{ id: string; at: number } | null>(null)
  return useQuery({
    queryKey: ['clip', clipId],
    queryFn: () => getClip(clipId),
    initialData: initial ?? undefined,
    retry: (count, err) => !isGone(err) && count < 2,
    refetchIntervalInBackground: false,
    refetchInterval: (query) => {
      const clip = query.state.data
      if (!clip) return query.state.error && !isGone(query.state.error) ? 5000 : false
      if (clip.status !== 'processing') return clip.claim?.status === 'pending' ? 3000 : false
      if (since.current?.id !== clipId) since.current = { id: clipId, at: Date.now() }
      return Date.now() - since.current.at < 60_000 ? 1500 : 5000
    },
  })
}
