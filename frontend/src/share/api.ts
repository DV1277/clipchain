// Sharing your own clips. The contract is shared/watch.ts.
import type { ClipShareResponse, MySharesResponse, ShareRequest, ShareStatus } from '@shared/watch.ts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { call } from '@/session/api'

const id = encodeURIComponent

export const getShare = (clipId: string) => call<ClipShareResponse>('GET', `/clips/${id(clipId)}/share`)
export const askShare = (clipId: string, body: ShareRequest) => call<ClipShareResponse>('POST', `/clips/${id(clipId)}/share`, body)
export const takeDown = (clipId: string) => call<ClipShareResponse>('DELETE', `/clips/${id(clipId)}/share`)
export const getShares = () => call<MySharesResponse>('GET', '/shares')

/** A person's decision arrives on its own, so a waiting share is asked about again. */
const waiting = (share: ShareStatus | null | undefined) => (share?.state !== 'asked' ? false : share.approved ? 5000 : 20_000)

export const useClipShare = (clipId: string, enabled: boolean) =>
  useQuery({
    queryKey: ['share', clipId],
    queryFn: () => getShare(clipId),
    enabled,
    retry: 1,
    refetchInterval: (q) => waiting(q.state.data?.share),
  })

export const useMyShares = (enabled: boolean) =>
  useQuery({
    queryKey: ['shares'],
    queryFn: getShares,
    enabled,
    retry: 1,
    refetchInterval: (q) => {
      const times = (q.state.data?.shares ?? []).map(waiting).filter((t) => t !== false)
      return times.length ? Math.min(...times) : false
    },
  })

/** After asking or taking down, every screen that shows the state hears of it. */
export function useKeepShare() {
  const client = useQueryClient()
  return (clipId: string, response: ClipShareResponse) => {
    client.setQueryData(['share', clipId], response)
    return client.invalidateQueries({ queryKey: ['shares'] })
  }
}
