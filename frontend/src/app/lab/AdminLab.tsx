'use client'
// The admin screen with made-up queues. Its keys are off here and no button
// does anything but open its own second step.
import '@/admin/admin.css'
import { useState } from 'react'
import type { AdminQueues, AdminReport, HeldClip, SharingRequest } from '@shared/watch.ts'
import { SmallScreen } from '@/admin/AdminApp'
import { AdminScreen, itemId, type Lists } from '@/admin/AdminScreen'
import type { Actions } from '@/admin/Decide'
import type { Tab } from '@/admin/words'
import { sampleClip } from '@/block/samples'
import { Glitch } from '@/ui/Glitch'

const HOUR = 3600
const uuid = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const iso = (hours: number) => new Date(Date.now() + hours * HOUR * 1000).toISOString()

const HELD: HeldClip[] = [
  {
    clipId: uuid(1),
    createdAt: iso(-5),
    title: 'Booster landing',
    category: 'Other',
    message: 'A person needs to review this clip because the two AI models disagree about how rare it is.',
    isExample: false,
    receipt: sampleClip('review-conflict').receipt,
    videoAvailable: true,
  },
  { clipId: uuid(2), createdAt: iso(-2), title: 'Hail on a car park', category: 'Weather', message: null, isExample: false, receipt: sampleClip('review-single').receipt, videoAvailable: true },
]

const SHARING: SharingRequest[] = [
  {
    clipId: uuid(3),
    title: 'Rocket booster lands upright',
    place: 'Cape coast',
    handle: 'sky_watcher',
    requestedAt: iso(-20),
    score: 8.1,
    category: 'Other',
    receipt: sampleClip('scored-rare').receipt,
    underReview: false,
    copyError: null,
    videoAvailable: true,
    videoDeletedAfter: iso(24 * 20),
  },
]

const report = (n: number, reason: AdminReport['reason'], hoursLeft: number, more: Partial<AdminReport> = {}): AdminReport => ({
  ticket: `CC-00000000000000A${n}`,
  matched: true,
  hidClip: reason === 'intimate_image' || reason === 'child_safety',
  reason,
  state: 'open',
  createdAt: iso(hoursLeft - 48),
  dueAt: iso(hoursLeft),
  decidedAt: null,
  clipId: uuid(3),
  url: null,
  details: 'That is me in the second half of the video. I did not agree to it being shared.\nPlease remove it.',
  contact: 'name@example.com',
  copyright: null,
  secondsLeft: hoursLeft * HOUR,
  share: {
    clipId: uuid(3),
    state: 'asked',
    approved: true,
    underReview: true,
    title: 'Rocket booster lands upright',
    place: null,
    reason: null,
    timedOut: false,
    requestedAt: iso(-70),
    liveAt: null,
    watchId: uuid(4),
  },
  ...more,
})

const REPORTS: AdminReport[] = [
  report(1, 'intimate_image', 2),
  report(2, 'child_safety', 31, { matched: false, hidClip: false, clipId: null, share: null, url: 'https://example.com/clip/unknown', contact: null, details: 'Saw this in Watch.' }),
  report(3, 'copyright', 120, {
    details: 'This is my footage.',
    contact: null,
    copyright: {
      signature: 'A Sample Person',
      work: 'My booster landing video, filmed in March.',
      name: 'A Sample Person',
      address: '1 Sample Street, Sampletown',
      phone: '+1 555 0100',
      email: 'name@example.com',
      goodFaith: true,
      accurate: true,
    },
  }),
  report(4, 'child_safety', 40, { details: 'A child is in this and should not be.' }),
]

const counts = (held: number, sharing: number, reports: number, urgent: number): AdminQueues => ({
  held,
  sharing,
  reports,
  urgentReports: urgent,
  urgentDueAt: urgent ? iso(2) : null,
})

const nothing = () => {}
const actions: Actions = {
  preview: async (_, reason) => `A person reviewed this clip and rejected it. Reason: ${reason}`,
  held: async () => {},
  sharing: async () => {},
  report: async () => {},
}

function Frame({ label, tab, list, numbers }: { label: string; tab: Tab; list: Lists[Tab]; numbers: AdminQueues }) {
  const [selected, setSelected] = useState<string | null>(list[0] ? itemId(list[0]) : null)
  const [fetchedAt] = useState(() => Date.now())
  return (
    <div className="vlab__row">
      <h3>{label}</h3>
      <div className="adlab">
        <AdminScreen
          counts={numbers}
          tab={tab}
          onTab={nothing}
          list={list}
          loadError={null}
          selected={selected}
          onSelect={setSelected}
          onNext={nothing}
          onRefresh={nothing}
          fetchedAt={fetchedAt}
          notice=""
          live={false}
          shortcuts
          onShortcuts={nothing}
          actions={actions}
          video={(_, urgent) => (
            <div className="adm-screen">
              <p>{urgent ? 'Not loaded. Showing it is logged with your name.' : 'The private video goes here.'}</p>
              {urgent && (
                <button type="button" className="adm-btn">
                  Show the video
                </button>
              )}
            </div>
          )}
        />
      </div>
    </div>
  )
}

export default function AdminLab() {
  return (
    <section className="vlab">
      <Glitch text="Admin" />
      <Frame label="nothing waiting" tab="held" list={[]} numbers={counts(0, 0, 0, 0)} />
      <Frame label="held clips" tab="held" list={HELD} numbers={counts(2, 0, 0, 0)} />
      <Frame label="sharing request" tab="sharing" list={SHARING} numbers={counts(0, 1, 0, 0)} />
      <Frame label="urgent report, two hours left" tab="reports" list={REPORTS} numbers={counts(2, 1, 4, 3)} />
      <div className="vlab__row">
        <h3>on a phone</h3>
        <div className="vlab__frame vlab__frame--phone">
          <SmallScreen counts={counts(2, 1, 3, 2)} />
        </div>
      </div>
    </section>
  )
}
