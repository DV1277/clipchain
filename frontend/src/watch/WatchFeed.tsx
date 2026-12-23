'use client'
// Watch: one clip at a time. On touch screens the browser's own snap scrolling
// is the swipe, so it follows the finger, carries its speed, can be caught
// mid-way and gives at the ends. With a mouse there is no column to scroll:
// buttons and arrow keys move one clip.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { WifiSlash } from '@phosphor-icons/react'
import type { CallLevel, FeedItem, Reveal } from '@shared/watch.ts'
import { ApiError } from '@/score/api'
import { useMe, useOnline } from '@/session/me'
import { wordsFor } from '@/session/words'
import { Button } from '@/ui/Button'
import { isCalm, useCalm } from '@/ui/calm'
import { getFeed, sendCall } from './api'
import { useWatchConfig } from './config'
import { WatchClosed, WatchLoading, WatchMessage, WatchOffline } from './states'
import { WatchCard } from './WatchCard'
import { WatchToolbar } from './WatchToolbar'

const CALL_ERRORS: Record<string, string> = {
  unreachable: 'Your call didn’t send. Check your signal and tap again.',
  rate_limited: 'That’s a lot of guesses. Try again in a while.',
  not_found: 'This clip just left Watch.',
}

const saveData = () => Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData)

function Feed({ kinds }: { kinds: string[] }) {
  const client = useQueryClient()
  const me = useMe()
  const online = useOnline()
  const calm = useCalm()
  const [kind, setKind] = useState('')
  const [index, setIndex] = useState(0)
  const [muted, setMuted] = useState(true)
  const [reveals, setReveals] = useState<Record<string, Reveal>>({})
  const [mine, setMine] = useState<Record<string, true>>({})
  const [pending, setPending] = useState<{ id: string; level: CallLevel } | null>(null)
  const [error, setError] = useState<{ id: string; words: string } | null>(null)
  const [fresh, setFresh] = useState<string | null>(null)
  const [said, setSaid] = useState('')
  const track = useRef<HTMLDivElement>(null)
  /** Set by a button or key, so the focus follows to the next clip. */
  const follow = useRef(false)

  const query = useInfiniteQuery({
    queryKey: ['feed', kind],
    queryFn: ({ pageParam }) => getFeed(pageParam, kind),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    // A fresh list each visit, and no reshuffling under someone's thumb.
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: (count, err) => !(err instanceof ApiError && err.status === 403) && count < 1,
  })

  // A takedown between pages can shift things: repeats are dropped.
  const items = useMemo(() => {
    const seen = new Set<string>()
    const out: FeedItem[] = []
    for (const page of query.data?.pages ?? []) {
      for (const item of page.items) {
        if (seen.has(item.watchId)) continue
        seen.add(item.watchId)
        out.push(item)
      }
    }
    return out
  }, [query.data])

  const last = items.length // the page after the last clip
  const at = Math.min(index, last)
  const current = items[at] ?? null

  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError && at >= items.length - 3) void fetchNextPage()
  }, [at, items.length, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage])

  const go = useCallback(
    (to: number) => {
      const el = track.current
      if (!el) return
      const next = Math.max(0, Math.min(to, el.children.length - 1))
      // The scroll itself moves the index, halfway there. Setting it here too
      // would flip it back and forth and drop the focus.
      follow.current = next !== Math.round(el.scrollTop / el.clientHeight)
      el.scrollTo({ top: next * el.clientHeight, behavior: isCalm() ? 'instant' : 'smooth' })
    },
    [],
  )

  useEffect(() => {
    if (!follow.current) return
    follow.current = false
    const slide = track.current?.children[at] as HTMLElement | undefined
    slide?.focus({ preventScroll: true })
  }, [at])

  // A turned phone or a resized window keeps the same clip in view.
  const where = useRef(at)
  where.current = at
  const ready = items.length > 0
  useEffect(() => {
    const el = track.current
    if (!el) return
    const observer = new ResizeObserver(() => el.scrollTo({ top: where.current * el.clientHeight, behavior: 'instant' }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [ready])

  const call = useCallback(
    async (item: FeedItem, level: CallLevel) => {
      setPending({ id: item.watchId, level })
      setError(null)
      try {
        const reveal = await sendCall(item.watchId, level)
        setReveals((r) => ({ ...r, [item.watchId]: reveal }))
        setFresh(item.watchId)
        // The first call of a visitor makes a temporary account.
        if (me.data === null) void client.invalidateQueries({ queryKey: ['me'] })
      } catch (err) {
        const code = err instanceof ApiError ? err.code : ''
        if (code === 'own_clip') setMine((m) => ({ ...m, [item.watchId]: true }))
        else if (code === 'watch_closed') void client.invalidateQueries({ queryKey: ['config'] })
        else setError({ id: item.watchId, words: CALL_ERRORS[code] ?? wordsFor(err) })
      } finally {
        setPending(null)
      }
    },
    [client, me.data],
  )

  const revealOf = (item: FeedItem) => reveals[item.watchId] ?? item.reveal
  const canCall = current !== null && !revealOf(current) && !current.isOwn && !mine[current.watchId] && !pending

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat) return
      if ((e.target as HTMLElement).closest?.('input, select, textarea, [role="dialog"], [contenteditable]')) return
      if (e.key === 'ArrowDown') go(at + 1)
      else if (e.key === 'ArrowUp') go(at - 1)
      else if (e.key === 'ArrowLeft' && canCall) void call(current, 'rare')
      else if (e.key === 'ArrowRight' && canCall) void call(current, 'seen')
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [at, canCall, current, go, call])

  useEffect(() => {
    if (current) setSaid(`Clip ${at + 1}. ${current.title}`)
    // A reveal arrives once: coming back to it later does not slam or take the focus again.
    setFresh((f) => (f === current?.watchId ? f : null))
  }, [at, current?.watchId])

  // Reduced motion: no sliding under the finger either. A swipe is a plain cut.
  const from = useRef<number | null>(null)

  const choose = (next: string) => {
    setKind(next)
    setIndex(0)
    setError(null)
    setFresh(null)
  }
  const toolbar = <WatchToolbar kinds={kinds} kind={kind} onKind={choose} muted={muted} onMuted={setMuted} watchId={current?.watchId ?? null} />

  let body
  if (query.data === undefined) {
    if (query.error instanceof ApiError && query.error.code === 'watch_closed') return <WatchClosed />
    body = !online ? (
      <WatchOffline as="h2" onRetry={() => void query.refetch()} />
    ) : query.error ? (
      <WatchMessage as="h2" title="No clips" action={<Button onClick={() => void query.refetch()}>Try again</Button>}>
        {wordsFor(query.error)}
      </WatchMessage>
    ) : (
      <WatchLoading />
    )
  } else if (!items.length && !hasNextPage) {
    body = kind ? (
      <WatchMessage as="h2" title="None yet" action={<Button onClick={() => choose('')}>Show all kinds</Button>}>
        No {kind.toLowerCase()} clips in Watch so far.
      </WatchMessage>
    ) : (
      <WatchMessage as="h2" title="Empty" action={<Button href="/score">Drop a clip</Button>}>
        No clips have been approved for Watch so far.
      </WatchMessage>
    )
  }

  return (
    <div className="watch watch--feed">
      <h1 className="r-vh">Watch</h1>
      {(ready || kind || !body) && toolbar}
      {!online && ready && (
        <p className="watch__offline" role="status">
          <WifiSlash size={18} weight="bold" aria-hidden />
          Offline. New clips need a connection.
        </p>
      )}
      {body ?? (
        <div
          ref={track}
          className="watch__track"
          data-calm={calm || undefined}
          onScroll={(e) => {
            const el = e.currentTarget
            const next = Math.round(el.scrollTop / el.clientHeight)
            if (next !== at) setIndex(next)
          }}
          onPointerDown={(e) => {
            from.current = calm && e.pointerType !== 'mouse' ? e.clientY : null
          }}
          onPointerUp={(e) => {
            const start = from.current
            from.current = null
            if (start !== null && Math.abs(e.clientY - start) > 60) go(at + (e.clientY < start ? 1 : -1))
          }}
        >
          {items.map((item, i) => (
            <article key={item.watchId} className="watch__slide" tabIndex={-1} inert={i !== at} aria-label={`Clip ${i + 1}: ${item.title}`}>
              {Math.abs(i - at) <= 2 && (
                <WatchCard
                  item={item}
                  reveal={revealOf(item)}
                  active={i === at}
                  near={Math.abs(i - at) <= 1}
                  still={calm || saveData()}
                  muted={muted}
                  onMuted={setMuted}
                  busy={pending?.id === item.watchId ? pending.level : null}
                  error={error?.id === item.watchId ? error.words : null}
                  own={item.isOwn || Boolean(mine[item.watchId])}
                  fresh={fresh === item.watchId}
                  onCall={(level) => void call(item, level)}
                  onNext={() => go(i + 1)}
                />
              )}
            </article>
          ))}
          <section className="watch__slide watch__end" tabIndex={-1} inert={at !== last} aria-label="End of the clips">
            {isFetchNextPageError ? (
              <WatchMessage as="h2" title="Stuck" action={<Button onClick={() => void fetchNextPage()}>Try again</Button>}>
                The next clips didn’t load.
              </WatchMessage>
            ) : hasNextPage ? (
              <WatchLoading />
            ) : (
              <WatchMessage
                as="h2"
                title="That’s all"
                action={
                  <div className="watch__endacts">
                    <Button href="/score">Drop a clip</Button>
                    <button type="button" className="plainbtn" onClick={() => go(0)}>
                      Back to the newest
                    </button>
                  </div>
                }
              >
                You’ve reached the last clip.
              </WatchMessage>
            )}
          </section>
        </div>
      )}
      <p className="r-vh" role="status">
        {said}
      </p>
    </div>
  )
}

export function Watch() {
  const config = useWatchConfig()
  const online = useOnline()
  if (config.watchOpen) return <Feed kinds={config.categories} />
  return (
    <div className="watch">
      {config.known ? (
        <WatchClosed />
      ) : !online ? (
        <WatchOffline onRetry={config.retry} />
      ) : config.failed ? (
        <WatchMessage title="No answer" action={<Button onClick={config.retry}>Try again</Button>}>
          Can’t reach Clipchain. Check your signal and try again.
        </WatchMessage>
      ) : (
        <WatchLoading />
      )}
    </div>
  )
}
