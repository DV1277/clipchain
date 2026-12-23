'use client'
// Your chain: every clip you have fed the machine, newest first.
import { useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useInfiniteQuery } from '@tanstack/react-query'
import { WifiSlash } from '@phosphor-icons/react'
import type { ChainClip, ChainFilter } from '@shared/account.ts'
import { Rain } from '@/block/Rain'
import { Button } from '@/ui/Button'
import { formatSol } from '@/lib/text'
import { ApiError } from '@/score/api'
import { getChain } from '@/session/api'
import { openClaim, openSignIn } from '@/session/entry'
import { useMe, useOnline } from '@/session/me'
import { wordsFor } from '@/session/words'
import { useMyShares } from '@/share/api'
import { ShareHost } from '@/share/ShareHost'
import { openShare } from '@/share/store'
import { ChainBlock, shareSubject, stillOf, toClaim } from './ChainBlock'
import type { Editing } from './EditSheets'
import './chain.css'

const EditSheet = dynamic(() => import('./EditSheets'), { ssr: false })
const Chain3D = dynamic(() => import('./Chain3D'), { ssr: false })

const FILTERS_FROM = 8

type Filter = ChainFilter | 'shared'

/** A block with nothing in it, drawn as its edges. */
function Wireframe() {
  return (
    <svg className="wire" viewBox="0 0 120 120" width="120" height="120" aria-hidden>
      <path d="M20 40h56v56H20zM44 18h56v56H44zM20 40l24-22M76 40l24-22M76 96l24-22M20 96l24-22" />
    </svg>
  )
}

export function ChainEmpty() {
  return (
    <div className="chain__empty">
      <Wireframe />
      <p>
        <b className="r-big">Nothing on your chain.</b>
        The last weird thing you filmed is a good start.
      </p>
      <Button href="/score">Drop a clip</Button>
    </div>
  )
}

export function Owed({ count, sol, busy, onClaim }: { count: number; sol: number; busy?: boolean; onClaim: () => void }) {
  return (
    <aside className="owed" aria-label="Bounties waiting">
      <p>
        <span>Unclaimed</span>
        <b className="r-data">{formatSol(sol)} SOL</b>
        <small>Test money. No cash value.</small>
      </p>
      <button type="button" className="owed__btn" aria-busy={busy || undefined} onClick={onClaim}>
        {count === 1 ? 'Claim it' : 'Claim newest'}
      </button>
    </aside>
  )
}

export function ChainView() {
  const me = useMe()
  const online = useOnline()
  const [filter, setFilter] = useState<Filter>('all')
  const [many, setMany] = useState(false)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [view3d, setView3d] = useState(false)
  const [claiming, setClaiming] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)

  // "Shared" is the whole chain, narrowed here: the server keeps no such filter.
  const listed: ChainFilter = filter === 'shared' ? 'all' : filter
  const account = Boolean(me.data && !me.data.user.isTemporary)
  const shares = useMyShares(account)
  const shareOf = new Map((shares.data?.shares ?? []).map((share) => [share.clipId, share]))

  const query = useInfiniteQuery({
    queryKey: ['chain', listed],
    queryFn: ({ pageParam }) => getChain(listed, pageParam, filter === 'shared' ? 50 : 20),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    // Offline, the request is still made: the saved copy answers it.
    networkMode: 'offlineFirst',
    retry: (count, err) => !(err instanceof ApiError && err.status === 401) && count < 1,
    refetchInterval: (q) =>
      q.state.data?.pages.some((p) => p.clips.some((c) => c.status === 'processing' || c.claim?.status === 'pending')) ? 4000 : false,
  })

  const pages = query.data?.pages
  const all: ChainClip[] = pages?.flatMap((p) => p.clips) ?? []
  const clips = filter === 'shared' ? all.filter((c) => shareOf.has(c.id)) : all
  // Older pages are fetched until every shared block has been found.
  const seeking = filter === 'shared' && (shares.isPending || (clips.length < shareOf.size && Boolean(query.hasNextPage) && !query.isError))
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query
  useEffect(() => {
    if (seeking && !shares.isPending && hasNextPage && !isFetchingNextPage) void fetchNextPage()
  }, [seeking, shares.isPending, hasNextPage, isFetchingNextPage, fetchNextPage])
  const unclaimed = pages?.[0]?.unclaimed
  const signedOut = query.error instanceof ApiError && query.error.status === 401
  const temporary = me.data?.user.isTemporary === true

  // Filters arrive with the eighth clip, and stay while one is chosen.
  useEffect(() => {
    if (filter === 'all' && (clips.length >= FILTERS_FROM || query.hasNextPage)) setMany(true)
  }, [filter, clips.length, query.hasNextPage])

  // Tapping "Your chain" signed out asks you to sign in, once.
  const asked = useRef(false)
  useEffect(() => {
    if (signedOut && me.data === null && !asked.current && online) {
      asked.current = true
      openSignIn('signin')
    }
  }, [signedOut, me.data, online])

  const claimNewest = async () => {
    setClaiming(true)
    const clip = clips.find(toClaim) ?? (await getChain('to_claim', null, 1).then((p) => p.clips[0], () => undefined))
    setClaiming(false)
    if (clip) openClaim(clip)
  }

  if (view3d && clips.length) return <Chain3D clips={clips} onBack={() => setView3d(false)} />

  const skeleton = (
    <div className="chain__grid" role="status" aria-label="Fetching your blocks">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="r-skeleton cb__skeleton" />
      ))}
    </div>
  )

  let body
  if (signedOut) {
    body = (
      <div className="chain__empty">
        <Wireframe />
        <p>Sign in to see your chain.</p>
        <Button onClick={() => openSignIn('signin')}>Sign in</Button>
      </div>
    )
  } else if (!pages) {
    body = query.error ? (
      <div className="chain__empty">
        <p role="alert">{online ? wordsFor(query.error) : 'Offline, and there is no saved copy on this device yet.'}</p>
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </div>
    ) : (
      skeleton
    )
  } else if (filter === 'shared' && (shares.isError || !clips.length)) {
    body = shares.isError ? (
      <div className="chain__empty">
        <p role="alert">{online ? wordsFor(shares.error) : 'Offline. Sharing needs a connection.'}</p>
        <Button onClick={() => void shares.refetch()}>Try again</Button>
      </div>
    ) : seeking ? (
      skeleton
    ) : (
      <div className="chain__empty">
        <p>Nothing shared yet. Open a block’s menu and pick Share.</p>
        <Button variant="second" onClick={() => setFilter('all')}>
          Show all blocks
        </Button>
      </div>
    )
  } else if (!clips.length) {
    body =
      filter === 'to_claim' ? (
        <div className="chain__empty">
          <p>Nothing left to claim.</p>
          <Button variant="second" onClick={() => setFilter('all')}>
            Show all blocks
          </Button>
        </div>
      ) : (
        <ChainEmpty />
      )
  } else {
    body = (
      <>
        <ul className="chain__grid">
          {clips.map((clip) => (
            <ChainBlock
              key={clip.id}
              clip={clip}
              still={stillOf(clip)}
              share={shareOf.get(clip.id)}
              onShare={() => openShare(shareSubject(clip))}
              onRename={() => setEditing({ clip, kind: 'rename', open: true })}
              onDelete={() => setEditing({ clip, kind: 'delete', open: true })}
            />
          ))}
        </ul>
        {query.hasNextPage && filter !== 'shared' && (
          <div className="chain__morebtn">
            <Button variant="quiet" busy={query.isFetchingNextPage ? 'Fetching' : null} onClick={() => void query.fetchNextPage()}>
              More blocks
            </Button>
          </div>
        )}
      </>
    )
  }

  return (
    <div className="chain">
      {(!online || (query.isRefetchError && !signedOut)) && pages && (
        <p className="chain__offline" role="status">
          <WifiSlash size={20} weight="bold" aria-hidden />
          {online ? 'Can’t reach Clipchain. Showing your saved clips.' : 'Offline. Showing your saved clips.'}
        </p>
      )}
      <div className="chain__head">
        <div className="chain__rain" aria-hidden>
          <Rain sha256={clips[0]?.sha256 ?? null} />
        </div>
        <h1 ref={heading} tabIndex={-1} className="r-big">
          Your chain
        </h1>
        <div className="chain__tools">
          {many && !signedOut && (
            <div className="chain__filters" role="group" aria-label="Which blocks">
              {(
                [
                  ['all', 'All'],
                  ['to_claim', 'To claim'],
                  ['shared', 'Shared'],
                ] as const
              )
                .filter(([value]) => value !== 'shared' || account)
                .map(([value, label]) => (
                <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {clips.length > 0 && (
            <div className="chain__3d">
              <Button small variant="second" onClick={() => setView3d(true)}>
                View as chain
              </Button>
            </div>
          )}
        </div>
      </div>

      {temporary && clips.length > 0 && (
        <p className="chain__lock">
          These live in this browser only until you sign in.{' '}
          <button type="button" className="plainbtn" onClick={() => openSignIn('lock')}>
            Lock it in
          </button>
        </p>
      )}
      {body}
      {unclaimed && unclaimed.count > 0 && !signedOut && <Owed count={unclaimed.count} sol={unclaimed.sol} busy={claiming} onClaim={claimNewest} />}
      {signedOut && (
        <p className="chain__foot">
          <Link href="/score">Or drop a clip first. The first one needs no account.</Link>
        </p>
      )}

      <ShareHost />
      {editing && (
        <EditSheet
          editing={editing}
          onClose={() => setEditing((e) => e && { ...e, open: false })}
          onDeleted={() => {
            setEditing((e) => e && { ...e, open: false })
            // The block and its menu are gone, so the focus goes to the heading.
            setTimeout(() => heading.current?.focus(), 400)
          }}
        />
      )}
    </div>
  )
}
