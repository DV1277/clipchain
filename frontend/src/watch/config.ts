// The two switches from GET /api/config. Both stay off until a person can check
// every shared clip, so nothing is shown as open until the server says so.
import { useQuery } from '@tanstack/react-query'
import type { ApiConfig } from '@shared/api.ts'
import type { WatchConfig } from '@shared/watch.ts'
import { getConfig } from '@/score/api'

export function useWatchConfig() {
  const { data, isError, refetch } = useQuery({ queryKey: ['config'], queryFn: getConfig, staleTime: 5 * 60_000 })
  const config = data as (ApiConfig & Partial<WatchConfig>) | undefined
  return {
    /** The server has answered. */
    known: Boolean(config),
    failed: isError && !config,
    watchOpen: Boolean(config?.watchOpen),
    sharingOpen: Boolean(config?.sharingOpen),
    categories: config?.categories ?? [],
    retry: () => void refetch(),
  }
}
