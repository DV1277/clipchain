'use client'
// The whole admin screen, drawn from what it is given. AdminApp feeds it from
// the API and /lab feeds it made-up queues.
import type { ReactNode, Ref } from 'react'
import type { AdminQueues, AdminReport, HeldClip, SharingRequest } from '@shared/watch.ts'
import { URGENT_REASONS } from '@shared/watch.ts'
import { REPO_URL } from '@/site/rules'
import { Countdown } from './Countdown'
import { HeldDecide, ReportDecide, SharingDecide, type Actions } from './Decide'
import { Judges } from './Judges'
import { useKeys } from './keys'
import { REASONS, TABS, when, type Tab } from './words'

export interface Lists {
  held: HeldClip[]
  sharing: SharingRequest[]
  reports: AdminReport[]
}

export interface ScreenProps {
  counts: AdminQueues | null
  tab: Tab
  onTab: (tab: Tab) => void
  /** null while loading. */
  list: Lists[Tab] | null
  loadError: string | null
  selected: string | null
  onSelect: (id: string) => void
  onNext: () => void
  onRefresh: () => void
  /** When the list arrived: report deadlines are counted from the server's "seconds left". */
  fetchedAt: number
  notice: string
  /** Whether this screen listens to the keyboard at all (not in /lab). */
  live: boolean
  shortcuts: boolean
  onShortcuts: (on: boolean) => void
  actions: Actions
  video: (clipId: string, urgent: boolean) => ReactNode
  headingRef?: Ref<HTMLHeadingElement>
}

export const itemId = (item: Lists[Tab][number]) => ('ticket' in item ? item.ticket : item.clipId)
/** A held clip has no title yet, so it goes by what the first judge saw. */
const heldTitle = (clip: HeldClip) => clip.title ?? clip.receipt?.models[0]?.eventType ?? 'Untitled'
const isUrgent = (r: AdminReport) => URGENT_REASONS.includes(r.reason)

const HINTS: Record<Tab, [string, string][]> = {
  held: [['A', 'approve'], ['R', 'reject'], ['N', 'next']],
  sharing: [['A', 'approve'], ['R', 'refuse'], ['N', 'next']],
  reports: [['A', 'keep'], ['R', 'take down'], ['C', 'close'], ['N', 'next']],
}

const EMPTY: Record<Tab, string> = {
  held: 'No held clips. A clip waits here when the judges disagree, one can’t answer, or the footage looks edited.',
  sharing: 'No sharing requests. One appears when someone asks to put a clip in Watch.',
  reports: 'No open reports. New ones arrive from the report page.',
}

/** A stranger's link is only ever followed if it is a web address. */
function Address({ url }: { url: string }) {
  return /^https?:\/\//i.test(url) ? (
    <a href={url} target="_blank" rel="noopener noreferrer nofollow">
      {url}
      <span className="adm-vh"> (a stranger’s link, opens in a new tab)</span>
    </a>
  ) : (
    <>{url}</>
  )
}

const Facts = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className="adm-facts">
    {rows.map(([k, v]) => (
      <div key={k}>
        <dt>{k}</dt>
        <dd>{v}</dd>
      </div>
    ))}
  </dl>
)

function Rows({ tab, list, selected, onSelect, fetchedAt }: Pick<ScreenProps, 'tab' | 'selected' | 'onSelect' | 'fetchedAt'> & { list: Lists[Tab] }) {
  const cells = (item: Lists[Tab][number]): [ReactNode, ReactNode, ReactNode] => {
    if ('ticket' in item) {
      const due = isUrgent(item) ? (
        <>
          <span aria-hidden>
            <Countdown deadline={fetchedAt + item.secondsLeft * 1000} />
          </span>
          <span className="adm-vh">due {when(item.dueAt)}</span>
        </>
      ) : (
        <span className="adm-count" data-state={item.secondsLeft < 0 ? 'over' : undefined}>
          {item.secondsLeft < 0 ? 'Overdue, was due ' : 'Due '}
          {when(item.dueAt)}
        </span>
      )
      return [<span key="r" className={isUrgent(item) ? 'adm-urgent' : undefined}>{REASONS[item.reason]}</span>, item.ticket, due]
    }
    if ('requestedAt' in item) return [item.title ?? 'Untitled', item.handle ? `@${item.handle}` : 'no handle', `Asked ${when(item.requestedAt)}`]
    return [heldTitle(item), item.category ?? 'No category', `Sent ${when(item.createdAt)}`]
  }
  return (
    <ul className="adm-list" aria-label="Waiting, in order">
      {list.map((item) => {
        const [a, b, c] = cells(item)
        const id = itemId(item)
        return (
          <li key={id}>
            <button type="button" aria-current={id === selected ? 'true' : undefined} onClick={() => onSelect(id)}>
              <span>{a}</span>
              <span>{b}</span>
              <span>{c}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function Item({ item, ...p }: ScreenProps & { item: Lists[Tab][number] }) {
  const keys = p.live && p.shortcuts
  const gone = <div className="adm-screen"><p>The video has been deleted.</p></div>
  let video: ReactNode
  let title: string
  let middle: ReactNode
  let decide: ReactNode

  if ('ticket' in item) {
    title = REASONS[item.reason]
    video = item.clipId ? p.video(item.clipId, isUrgent(item)) : <div className="adm-screen"><p>This report matched no clip.</p></div>
    middle = (
      <>
        {isUrgent(item) && (
          <p className="adm-deadline">
            <Countdown deadline={p.fetchedAt + item.secondsLeft * 1000} />
          </p>
        )}
        {isUrgent(item) && item.matched && !item.hidClip && (
          <p className="adm-warn">This report did not hide the clip: a person kept it after an earlier report for the same reason. It can be seen while you decide.</p>
        )}
        {item.reason === 'child_safety' && (
          <p className="adm-warn">
            If this shows sexual abuse of a child: look no more than you need, and do not download, copy, forward or screenshot it. Report it yourself to the NCMEC CyberTipline, report.cybertip.org, then use “Reported to NCMEC” here, which removes it and keeps it. Do not use Take down for this. Clipchain does not report it for you.{' '}
            <a href={`${REPO_URL}/blob/main/docs/MODERATION.md`} target="_blank" rel="noopener noreferrer">
              Read the steps
            </a>
          </p>
        )}
        <Facts
          rows={[
            ['Ticket', <code key="t">{item.ticket}</code>],
            ['Received', when(item.createdAt)],
            ['Due', when(item.dueAt)],
            ['Clip', item.clipId ? <code key="c">{item.clipId}</code> : 'No match'],
            ...(item.url ? [['Link given', <Address key="u" url={item.url} />] as [string, ReactNode]] : []),
            ['In Watch', !item.share ? 'Never shared' : item.share.underReview ? 'Hidden while this is checked' : { asked: 'Waiting for approval', live: 'Showing', refused: 'Refused', taken_down: 'Taken down' }[item.share.state]],
            ...(item.share?.title ? [['Shared as', item.share.title] as [string, ReactNode]] : []),
          ]}
        />
        <h3>What they wrote</h3>
        <p className="adm-words">{item.details}</p>
        {item.copyright ? (
          <>
            <h3>Copyright notice</h3>
            <Facts
              rows={[
                ['Work', item.copyright.work],
                ['Name', item.copyright.name],
                ['Postal address', item.copyright.address],
                ['Phone', item.copyright.phone],
                ['Email', item.copyright.email],
                ['Good faith belief', 'Ticked'],
                ['Accurate, and allowed to act', 'Ticked, under penalty of perjury'],
                ['Signed', item.copyright.signature],
              ]}
            />
          </>
        ) : (
          <>
            <h3>Contact</h3>
            <p className="adm-words">{item.contact ?? 'None given.'}</p>
          </>
        )}
      </>
    )
    decide = <ReportDecide key={item.ticket} report={item} keys={keys} actions={p.actions} />
  } else if ('requestedAt' in item) {
    title = item.title ?? 'Untitled'
    video = item.videoAvailable ? p.video(item.clipId, false) : gone
    middle = (
      <>
        {item.underReview && <p className="adm-warn">A report about this clip is open. It can’t be approved until the report is decided.</p>}
        {item.copyError && <p className="adm-warn">An earlier approval could not make the public copy: {item.copyError}</p>}
        <Facts
          rows={[
            ['Shown as', item.handle ? `@${item.handle}` : 'No handle'],
            ['Place', item.place ?? 'Not given'],
            ['Score', item.score === null ? 'None' : item.score.toFixed(1)],
            ['Kind', item.category ?? 'None'],
            ['Asked', when(item.requestedAt)],
            ...(item.videoDeletedAfter ? [['Approve before', `${when(item.videoDeletedAfter)}, when the request closes and the video is deleted`] as [string, ReactNode]] : []),
            ['Clip', <code key="c">{item.clipId}</code>],
          ]}
        />
        <Judges receipt={item.receipt} />
      </>
    )
    decide = <SharingDecide key={item.clipId} request={item} keys={keys} actions={p.actions} />
  } else {
    title = heldTitle(item)
    video = item.videoAvailable ? p.video(item.clipId, false) : gone
    middle = (
      <>
        {item.message && <p className="adm-warn">The owner was told: “{item.message}”</p>}
        <Facts
          rows={[
            ['Sent', when(item.createdAt)],
            ['Kind', item.category ?? 'None'],
            ...(item.isExample ? [['Example', 'Added by the site, never paid'] as [string, ReactNode]] : []),
            ['Clip', <code key="c">{item.clipId}</code>],
          ]}
        />
        <Judges receipt={item.receipt} />
      </>
    )
    decide = <HeldDecide key={item.clipId} clip={item} keys={keys} actions={p.actions} />
  }

  return (
    <div className="adm-item">
      <div className="adm-col" key={`v${itemId(item)}`}>
        {video}
      </div>
      <div className="adm-col" key={`m${itemId(item)}`}>
        <h2 ref={p.headingRef} tabIndex={-1}>
          {title}
        </h2>
        {middle}
      </div>
      <div className="adm-col adm-col--decide" role="group" aria-label="Decision">
        {decide}
      </div>
    </div>
  )
}

export function AdminScreen(p: ScreenProps) {
  const { counts, tab, list } = p
  useKeys(p.live && p.shortcuts, { n: p.onNext, 1: () => p.onTab('held'), 2: () => p.onTab('sharing'), 3: () => p.onTab('reports') })
  const item = list?.find((i) => itemId(i) === p.selected) ?? null

  return (
    <div className="adm">
      <header className="adm-top">
        <h1>Clipchain admin</h1>
        <nav aria-label="Queues">
          {TABS.map((t) => (
            <button key={t.id} type="button" aria-current={t.id === tab ? 'page' : undefined} onClick={() => p.onTab(t.id)}>
              {t.label} <b>{counts ? counts[t.id] : '…'}</b>
              {t.id === 'reports' && Boolean(counts?.urgentReports) && <em>{counts!.urgentReports} urgent</em>}
            </button>
          ))}
        </nav>
        {counts?.urgentDueAt && (
          <p className="adm-next">
            First urgent report: <Countdown deadline={Date.parse(counts.urgentDueAt)} />
          </p>
        )}
        <button type="button" className="adm-btn" onClick={p.onRefresh}>
          Reload
        </button>
      </header>

      <main className="adm-main">
        {p.loadError ? (
          <div className="adm-empty">
            <p role="alert">{p.loadError}</p>
            <button type="button" className="adm-btn" onClick={p.onRefresh}>
              Try again
            </button>
          </div>
        ) : !list ? (
          <p className="adm-empty" role="status">
            Loading the queue…
          </p>
        ) : !list.length ? (
          <p className="adm-empty">{EMPTY[tab]}</p>
        ) : (
          <>
            <Rows tab={tab} list={list} selected={p.selected} onSelect={p.onSelect} fetchedAt={p.fetchedAt} />
            {item && <Item {...p} item={item} />}
          </>
        )}
      </main>

      <footer className="adm-keys">
        <p>
          {HINTS[tab].map(([k, what]) => (
            <span key={k} data-off={!p.shortcuts || undefined}>
              <kbd>{k}</kbd> {what}
            </span>
          ))}
          <span data-off={!p.shortcuts || undefined}>
            <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> queue
          </span>
          <span data-off={!p.shortcuts || undefined}>
            <kbd>Enter</kbd> send, <kbd>Esc</kbd> cancel
          </span>
        </p>
        <label>
          <input type="checkbox" checked={p.shortcuts} onChange={(e) => p.onShortcuts(e.target.checked)} />
          Single-key shortcuts
        </label>
        <p className="adm-notice" role="status">
          {p.notice}
        </p>
      </footer>
    </div>
  )
}
