'use client'
// Loads the queues and carries out decisions. Every list and video asked for
// here is written to the server's log, so nothing is polled but the counts.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AdminQueues } from '@shared/watch.ts'
import { AdminScreen, itemId, type Lists } from './AdminScreen'
import { AdminError, decideHeld, decideReport, decideSharing, getHeld, getQueues, getReports, getSharing, previewReject } from './api'
import type { Actions } from './Decide'
import { AdminVideo } from './Video'
import { wordsFor, type Tab } from './words'

const COUNT_EVERY_MS = 2 * 60_000
const KEYS_SETTING = 'cc-admin-keys'
// After these the queue on screen is out of date.
const STALE = ['already_decided', 'not_in_review', 'not_found', 'not_in_a_queue', 'under_review']
const WIDE = '(min-width: 1024px)'

const load: { [T in Tab]: () => Promise<Lists[T]> } = {
  held: () => getHeld().then((r) => r.clips),
  sharing: () => getSharing().then((r) => r.requests),
  reports: () => getReports().then((r) => r.reports),
}

const useWide = () =>
  useSyncExternalStore(
    (change) => {
      const media = window.matchMedia(WIDE)
      media.addEventListener('change', change)
      return () => media.removeEventListener('change', change)
    },
    () => window.matchMedia(WIDE).matches,
    () => true,
  )

/** Where the work is: urgent reports first, then the first queue with anything in it. */
const startAt = (q: AdminQueues): Tab => (q.urgentReports ? 'reports' : q.held ? 'held' : q.sharing ? 'sharing' : q.reports ? 'reports' : 'held')

export function SmallScreen({ counts }: { counts: AdminQueues | null }) {
  return (
    <main className="adm-small">
      <h1>Use a larger screen</h1>
      <p>The queues need a computer. Waiting now:</p>
      {counts ? (
        <ul>
          <li>Held clips: {counts.held}</li>
          <li>Sharing requests: {counts.sharing}</li>
          <li>
            Reports: {counts.reports}
            {counts.urgentReports > 0 && <b> ({counts.urgentReports} urgent)</b>}
          </li>
        </ul>
      ) : (
        <p role="status">Counting…</p>
      )}
    </main>
  )
}

export default function AdminApp() {
  const client = useQueryClient()
  const wide = useWide()
  const [picked, setTab] = useState<Tab | null>(null)
  const [wanted, setSelected] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [shortcuts, setShortcuts] = useState(() => localStorage.getItem(KEYS_SETTING) !== 'off')
  const heading = useRef<HTMLHeadingElement>(null)
  const move = useRef(false)

  const queues = useQuery({ queryKey: ['admin', 'queues'], queryFn: getQueues, refetchInterval: COUNT_EVERY_MS, retry: 1 })
  const counts = queues.data ?? null
  if (!picked && counts) setTab(startAt(counts))
  const tab = picked ?? 'held'

  const query = useQuery<Lists[Tab]>({
    queryKey: ['admin', 'list', tab],
    queryFn: load[tab],
    enabled: wide && Boolean(picked),
    staleTime: 60_000,
    retry: 1,
  })
  const list = query.data ?? null
  const ids = list?.map(itemId) ?? []
  const selected = wanted && ids.includes(wanted) ? wanted : (ids[0] ?? null)

  // The count moved since the list was read: read the list again.
  const count = counts?.[tab]
  const { refetch, dataUpdatedAt } = query
  useEffect(() => {
    if (count !== undefined && list && count !== list.length && queues.dataUpdatedAt > dataUpdatedAt) void refetch()
  }, [count, list, queues.dataUpdatedAt, dataUpdatedAt, refetch])

  const urgent = counts?.urgentReports
  const [seenUrgent, setSeenUrgent] = useState(urgent)
  if (urgent !== seenUrgent) {
    setSeenUrgent(urgent)
    if (seenUrgent !== undefined && urgent !== undefined && urgent > seenUrgent) setNotice('A new urgent report has arrived.')
  }

  // Signed out, or no longer an admin: ask who this is, and the page closes itself.
  const failure = queues.error ?? query.error
  useEffect(() => {
    if (failure instanceof AdminError && (failure.status === 401 || failure.status === 403)) void client.invalidateQueries({ queryKey: ['me'] })
  }, [failure, client])

  // After N or a decision, focus goes to the new item, which also reads it out.
  useEffect(() => {
    if (!move.current || !heading.current) return
    move.current = false
    heading.current.focus()
  })

  const reload = () => {
    void queues.refetch()
    if (picked) void refetch()
  }

  /** Runs a decision, then moves to the next item in the queue. */
  const settle = async (id: string, run: () => Promise<unknown>, said: string) => {
    try {
      await run()
    } catch (err) {
      if (err instanceof AdminError && STALE.includes(err.code)) {
        setNotice(wordsFor(err))
        reload()
      }
      if (err instanceof AdminError && (err.status === 401 || err.status === 403)) void client.invalidateQueries({ queryKey: ['me'] })
      throw err
    }
    const at = ids.indexOf(id)
    setSelected(ids[at + 1] ?? ids[at - 1] ?? null)
    move.current = true
    client.setQueryData<Lists[Tab]>(['admin', 'list', tab], (old) => old && (old as { clipId: string | null; ticket?: string }[]).filter((i) => (i.ticket ?? i.clipId) !== id) as Lists[Tab])
    // The count follows at once. The reload below puts right anything else that closed with it.
    client.setQueryData<AdminQueues>(['admin', 'queues'], (old) => old && { ...old, [tab]: Math.max(0, old[tab] - 1) })
    const left = ids.length - 1
    setNotice(`${said} ${left === 0 ? 'This queue is empty.' : `${left} left in this queue.`}`)
    reload()
  }

  const actions: Actions = {
    preview: previewReject,
    held: (id, body) => settle(id, () => decideHeld(id, body), body.decision === 'approve' ? 'Approved.' : 'Rejected.'),
    sharing: (id, body) => settle(id, () => decideSharing(id, body), body.decision === 'approve' ? 'Approved. The public copy is being made.' : 'Refused.'),
    report: (ticket, body) => settle(ticket, () => decideReport(ticket, body), { take_down: 'Taken down.', keep: 'Kept.', close: 'Closed.', report_ncmec: 'Removed, and the files are kept.' }[body.action]),
  }

  if (!wide) return <SmallScreen counts={counts} />

  const problem = query.error ?? queues.error
  return (
    <AdminScreen
      counts={counts}
      tab={tab}
      onTab={(next) => {
        setTab(next)
        setSelected(null)
        setNotice('')
      }}
      list={list}
      loadError={problem && !list ? wordsFor(problem) : null}
      selected={selected}
      onSelect={setSelected}
      onNext={() => {
        if (!selected || ids.length < 2) return setNotice(ids.length ? 'This is the only one.' : 'This queue is empty.')
        setSelected(ids[(ids.indexOf(selected) + 1) % ids.length])
        setNotice('')
        move.current = true
      }}
      onRefresh={reload}
      fetchedAt={dataUpdatedAt}
      notice={notice}
      live
      shortcuts={shortcuts}
      onShortcuts={(on) => {
        setShortcuts(on)
        localStorage.setItem(KEYS_SETTING, on ? 'on' : 'off')
      }}
      actions={actions}
      video={(clipId, ask) => <AdminVideo key={clipId} clipId={clipId} ask={ask} />}
      headingRef={heading}
    />
  )
}
