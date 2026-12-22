'use client'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useSyncExternalStore } from 'react'
import { ApiError } from '@/score/api'
import { useConfig } from '@/score/queries'
import { getMe, type AccountConfig } from './api'

/** Who is asking: null when there is no session at all. */
export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: () =>
      getMe().catch((err) => {
        if (err instanceof ApiError && err.status === 401) return null
        throw err
      }),
    staleTime: 30_000,
    retry: 1,
    networkMode: 'offlineFirst',
  })
}

/** Which sign-in methods the server has switched on. Undefined until it answers. */
export const useAuthMethods = () => (useConfig() as AccountConfig).auth

export const useOnline = () =>
  useSyncExternalStore(
    (change) => {
      window.addEventListener('online', change)
      window.addEventListener('offline', change)
      return () => {
        window.removeEventListener('online', change)
        window.removeEventListener('offline', change)
      }
    },
    () => navigator.onLine,
    () => true,
  )

/** Drops every saved /api answer, so the next person on this device sees nothing of this one. */
async function forgetSaved() {
  if (!('caches' in window)) return
  for (const name of await caches.keys()) {
    const cache = await caches.open(name)
    for (const request of await cache.keys()) {
      if (new URL(request.url).pathname.startsWith('/api/')) await cache.delete(request)
    }
  }
}

/** After signing out or deleting: nothing cached about the old account survives. */
export function useForgetAccount() {
  const client = useQueryClient()
  return useCallback(async () => {
    const [{ useQueue, hydrateQueue, forgetClip }] = await Promise.all([import('@/score/store'), forgetSaved().catch(() => {})])
    await hydrateQueue()
    useQueue.setState({ job: null, watching: null })
    await forgetClip()
    await client.resetQueries()
  }, [client])
}
