'use client'
import { useCallback, useEffect, useState } from 'react'
import { ApiConfig, ApiError, Clip, getClip, getConfig } from './api'

export function useConfig() {
  const [config, setConfig] = useState<ApiConfig | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    setFailed(false)
    getConfig().then(
      (c) => live && setConfig(c),
      () => live && setFailed(true)
    )
    return () => {
      live = false
    }
  }, [attempt])

  return { config, failed, retry: () => setAttempt((n) => n + 1) }
}

const isMoving = (clip: Clip) => clip.status === 'processing' || clip.claim?.status === 'pending'

/** Loads a clip and keeps polling while it is being analysed or paid. */
export function useClip(id: string | null) {
  const [clip, setClip] = useState<Clip | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [attempt, setAttempt] = useState(0)
  // In the dependency list below so polling restarts when a claim is posted.
  const moving = clip !== null && clip.id === id && isMoving(clip)

  useEffect(() => {
    if (!id) {
      setClip(null)
      setError(null)
      return
    }
    let live = true
    let timer: ReturnType<typeof setTimeout>
    const load = async () => {
      let again = moving
      try {
        const next = await getClip(id)
        if (!live) return
        setClip(next)
        setError(null)
        again = isMoving(next)
      } catch (err) {
        if (!live) return
        setError(err instanceof ApiError ? err : new ApiError('unknown', 'Could not load this clip.', 0))
      }
      if (again) timer = setTimeout(load, 2000)
    }
    load()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [id, attempt, moving])

  const refresh = useCallback(() => setAttempt((n) => n + 1), [])
  return { clip: clip && clip.id === id ? clip : null, error, refresh, setClip }
}
