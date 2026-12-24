// Sharing, Watch, reports and the admin queues: what the screens send and get
// back. The server side is backend/src/watch/ and
// backend/src/routes/{watch,reports,admin}.ts.
//
// Call everything on the website's own origin (fetch('/api/...')), as in
// account.ts. Errors have the usual shape { error: { code, message } }.
import type { Receipt } from './api.ts'
import type { FrequencyClass } from './rarity.ts'

export type WatchErrorCode =
  | 'sharing_closed' // 403  SHARING_OPEN is off
  | 'watch_closed' // 403  WATCH_OPEN is off
  | 'sign_in_required' // 403  a temporary account cannot share
  | 'not_signed_in' // 401
  | 'admin_only' // 403
  | 'not_found' // 404  also another account's clip
  | 'invalid_request' // 400
  | 'confirm_required' // 400  one of the three tick boxes is missing
  | 'handle_required' // 400  first share: send a handle
  | 'handle_invalid' // 400
  | 'handle_taken' // 409
  | 'not_shareable' // 409  not scored, a demo, or a clip that may never be in Watch
  | 'video_gone' // 409  the original has been deleted
  | 'already_shared' // 409  asked for or live already
  | 'under_review' // 409  an urgent report about this clip is open
  | 'daily_limit_reached' // 429  5 share requests a day
  | 'own_clip' // 409  you cannot guess your own clip
  | 'already_decided' // 409
  | 'not_in_a_queue' // 403  admins only watch videos that are waiting on them
  | 'link_expired' // 403
  | 'rate_limited' // 429

/** The two switches, added to GET /api/config. Both false until the legal work is done. */
export interface WatchConfig {
  sharingOpen: boolean
  watchOpen: boolean
}

// ------------------------------------------------------------- sharing --------

export type ShareState = 'asked' | 'live' | 'refused' | 'taken_down'

/**
 * While a request to share is waiting, the original is kept up to this many days
 * past its usual deletion. Still undecided then, it is deleted and the request
 * is closed.
 */
export const SHARE_HOLD_DAYS = 7

/** What the owner of a clip sees about sharing it. */
export interface ShareStatus {
  clipId: string
  state: ShareState
  /** state 'asked' and already approved: the shared copy is being made. */
  approved: boolean
  /** A report about this clip is being checked, so it is hidden from Watch. */
  underReview: boolean
  title: string | null
  place: string | null
  /** Why it was refused, when state is 'refused'. */
  reason: string | null
  /** state 'refused' because nobody decided in time, not by a person's choice. */
  timedOut: boolean
  requestedAt: string
  liveAt: string | null
  /** The id it has in Watch. */
  watchId: string
}

/** GET /api/clips/:id/share (owner). `share` is null when never asked. */
export interface ClipShareResponse {
  share: ShareStatus | null
  /** The account's handle, or null: then the form must ask for one. */
  handle: string | null
}

/** GET /api/shares (signed in): every clip of yours that was ever shared, for the "Shared" filter. */
export interface MySharesResponse {
  shares: ShareStatus[]
}

/**
 * POST /api/clips/:id/share (owner, signed in, not temporary). 202 is
 * ClipShareResponse. All three confirmations must be true.
 */
export interface ShareRequest {
  title: string // 1 to 120 characters; prefill with the clip's title
  place?: string | null // up to 80 characters
  /** Needed only when the account has no handle yet. 3 to 20 of a-z, 0-9, _. */
  handle?: string
  confirmations: {
    /** "No recognisable people without their permission." */
    peopleAgreed: true
    /** "No private places." */
    noPrivatePlaces: true
    /** "Anyone can see this until I take it down." */
    publicUntilTakenDown: true
  }
}

// DELETE /api/clips/:id/share (owner). 200 is ClipShareResponse. Works at any
// time, also with sharing switched off.

// ---------------------------------------------------------------- feed --------

/** No order may follow from the scores, or it would give guesses away. */
export type FeedSort = 'newest'
export type CallLevel = 'rare' | 'seen'

/** Once 10 people have called a clip, how they called it (yours included). */
export interface CallTally {
  total: number
  rare: number
  seen: number
}

/** What a guess unlocks. Nothing here is sent for a clip you have not called. */
export interface Reveal {
  yourCall: CallLevel
  /** The clip's own id, for the link to /clip/[id]. */
  clipId: string
  score: number
  level: FrequencyClass
  /** null until there are 10 calls. */
  calls: CallTally | null
}

export interface FeedItem {
  /** NOT the clip id. Use it to call and to report. */
  watchId: string
  videoUrl: string
  posterUrl: string
  title: string
  handle: string | null
  place: string | null
  category: string | null
  /** Show "This clip flashes. Tap to play." and never autoplay. */
  flashes: boolean
  isExample: boolean
  /** Examples only. */
  credit: { author: string; licence: string; sourceUrl: string } | null
  /** Yours: show no question, you cannot guess it. */
  isOwn: boolean
  /** null until you have called it. */
  reveal: Reveal | null
}

/**
 * GET /api/feed?cursor&sort=newest&kind=<category>. 10 at a time, never two in
 * a row from one person (examples do not count: they are nobody's). Send the
 * same kind with a cursor. A takedown between pages can shift things, so drop
 * repeats by watchId.
 */
export interface FeedResponse {
  items: FeedItem[]
  nextCursor: string | null
}

/**
 * POST /api/clips/:watchId/call. No sign-in needed (a temporary account is made).
 * 200 is Reveal. One call per person per clip: calling again returns the first.
 */
export interface CallRequest {
  level: CallLevel
}

// ------------------------------------------------------------- reports --------

export const REPORT_REASONS = ['intimate_image', 'child_safety', 'copyright', 'privacy', 'violence_danger', 'other'] as const
export type ReportReason = (typeof REPORT_REASONS)[number]
/**
 * These hide the clip and its result page at once and are due in 48 hours. The
 * rest in 7 days. Once a person has kept a clip against an intimate-image
 * report, another one is still due in 48 hours but hides nothing. A
 * child-safety report always hides.
 */
export const URGENT_REASONS: readonly ReportReason[] = ['intimate_image', 'child_safety']
export type ReportState = 'open' | 'taken_down' | 'kept' | 'closed'

/**
 * How long a reported child-safety clip's files are kept after an admin reports
 * it to NCMEC: 18 U.S.C. 2258A(h), as amended by the REPORT Act of 2024, sets
 * one year. Confirmed with the lawyer on 24 Dec 2026.
 */
export const PRESERVATION_YEARS = 1

/**
 * How long after a report is closed its contact details and free text are
 * deleted. Confirmed with the lawyer on 24 Dec 2026.
 */
export const REPORT_DETAILS_YEARS = 1

/** What a copyright report has to hold (17 U.S.C. 512(c)(3)(A)). The material
 *  complained of is the report's own `clip`. */
export interface CopyrightClaim {
  /** The electronic signature: the full name, typed. */
  signature: string // up to 100 characters
  /** Which copyrighted work it is. */
  work: string // up to 2000
  name: string // up to 200
  address: string // postal, up to 500
  phone: string // up to 40
  email: string // up to 200
  /** A good faith belief that the use is not allowed by the owner, their agent or the law. */
  goodFaith: true
  /** The information is accurate and, under penalty of perjury, the sender is
   *  the owner or may act for the owner. */
  accurate: true
}

/** POST /api/reports, no account needed. 201 is ReportStatus. */
export interface ReportRequest {
  /** A watchId, a clip id, or a link to the clip or its video. */
  clip: string // up to 500 characters
  reason: ReportReason
  details: string // 1 to 2000 characters
  contact?: string | null // up to 200 characters
  /** Required when reason is 'copyright', ignored otherwise. */
  copyright?: CopyrightClaim
}

/** GET /api/reports/:ticket. Holds nothing personal. */
export interface ReportStatus {
  ticket: string
  reason: ReportReason
  state: ReportState
  createdAt: string
  dueAt: string
  decidedAt: string | null
  /** False when the link or id given matched no clip, so an urgent report has
   *  hidden nothing yet: check it and report again with the clip's own link. */
  matched: boolean
  /** This report hid the clip when it arrived. */
  hidClip: boolean
}

// --------------------------------------------------------------- admin --------
//
// Every route under /api/admin needs role 'admin' (MeResponse.user.role). Every
// view and decision is written to the audit log.

/** GET /api/admin/queues */
export interface AdminQueues {
  held: number
  sharing: number
  reports: number
  /** Open intimate-image and child-safety reports. */
  urgentReports: number
  /** The earliest due time among the urgent ones. */
  urgentDueAt: string | null
}

/** GET /api/admin/held */
export interface HeldClip {
  clipId: string
  createdAt: string
  title: string | null
  category: string | null
  message: string | null
  isExample: boolean
  /** Both models' answers. */
  receipt: Receipt | null
  videoAvailable: boolean
}
export interface HeldResponse {
  clips: HeldClip[]
}

/** POST /api/admin/held/:clipId/preview: the exact words the person will see. */
export interface RejectPreviewRequest {
  reason: string
}
export interface RejectPreviewResponse {
  message: string
}

/** POST /api/admin/held/:clipId */
export type HeldDecision =
  | { decision: 'approve'; score: string | number } // 0.0 to 10.0, one decimal
  | { decision: 'reject'; reason: string } // up to 300 characters
export interface HeldDecisionResponse {
  clipId: string
  status: 'scored' | 'rejected'
  score: number | null
  message: string | null
}

/** GET /api/admin/sharing: requests nobody has decided, oldest first. */
export interface SharingRequest {
  clipId: string
  title: string | null
  place: string | null
  handle: string | null
  requestedAt: string
  score: number | null
  category: string | null
  receipt: Receipt | null
  underReview: boolean
  /** An earlier approval whose copy could not be made. */
  copyError: string | null
  videoAvailable: boolean
  /** When the request is closed and the original deleted, if it is not live by
   *  then. Null for a clip that has been live before. */
  videoDeletedAfter: string | null
}
export interface SharingResponse {
  requests: SharingRequest[]
}

/** POST /api/admin/sharing/:clipId. 200 is ShareStatus. */
export type SharingDecision = { decision: 'approve' } | { decision: 'refuse'; reason: string }

/**
 * GET /api/admin/reports: open ones; intimate images first, then child safety,
 * then by due time. url, details and contact are whatever a stranger typed: show
 * them as text, and never make a link of anything but http(s).
 */
export interface AdminReport extends ReportStatus {
  clipId: string | null
  url: string | null
  details: string
  contact: string | null
  /** Copyright reports only. */
  copyright: CopyrightClaim | null
  secondsLeft: number // negative when overdue
  share: ShareStatus | null
}
export interface ReportsResponse {
  reports: AdminReport[]
}

/**
 * POST /api/admin/reports/:ticket. 'keep' needs a note. 200 is ReportStatus.
 * 'report_ncmec' is for child-safety reports: it removes the clip and keeps its
 * files apart for PRESERVATION_YEARS. It needs `cybertipReport`, the number
 * NCMEC gave. The public ticket then reads as 'taken_down'.
 */
export interface ReportDecision {
  action: 'take_down' | 'keep' | 'close' | 'report_ncmec'
  note?: string
  cybertipReport?: string // up to 100 characters
}

/** GET /api/admin/clips/:id/video. Use `url` as it is in a <video>. */
export interface AdminVideoResponse {
  url: string
  expiresInSeconds: number
  source: 'original' | 'shared_copy'
}
