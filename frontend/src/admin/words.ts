import type { ReportReason } from '@shared/watch.ts'
import { CLASSES, type FrequencyClass } from '@shared/rarity.ts'
import { AdminError } from './api'

export type Tab = 'held' | 'sharing' | 'reports'
export const TABS: { id: Tab; label: string; key: string }[] = [
  { id: 'held', label: 'Held clips', key: '1' },
  { id: 'sharing', label: 'Sharing requests', key: '2' },
  { id: 'reports', label: 'Reports', key: '3' },
]

export const REASONS: Record<ReportReason, string> = {
  intimate_image: 'Intimate image without consent',
  child_safety: 'Child may be at risk',
  copyright: 'Copyright',
  privacy: 'Privacy',
  violence_danger: 'Violence or danger',
  other: 'Something else',
}

export const levelOf = (id: FrequencyClass) => CLASSES.find((c) => c.id === id) ?? CLASSES[0]
export const range = (id: FrequencyClass) => `${(levelOf(id).low / 10).toFixed(1)} to ${(levelOf(id).high / 10).toFixed(1)}`

export const AUTHENTICITY: Record<string, string> = {
  original: 'Original footage',
  screen_recording: 'Recording of a screen',
  edited_or_synthetic: 'Edited or computer-made',
}

export const PROVIDERS = [
  { id: 'gemini', name: 'Gemini' },
  { id: 'twelvelabs', name: 'TwelveLabs' },
] as const

export const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const ERRORS: Record<string, string> = {
  already_decided: 'This was already decided. The queue has been reloaded.',
  not_in_review: 'This clip is no longer waiting for review. The queue has been reloaded.',
  under_review: 'A report about this clip is open. Decide the report first.',
  video_gone: 'The video has been deleted, so this can’t be approved.',
  no_clip: 'This report matched no clip, so there is nothing to take down.',
  not_child_safety: 'Only a child-safety report can be marked as reported to NCMEC.',
  not_in_a_queue: 'This clip is no longer waiting on a decision, so its video can’t be opened.',
  not_found: 'That is no longer there. Reload the queue.',
  rate_limited: 'Too many requests this hour. Wait a few minutes, then try again.',
  unreachable: 'Can’t reach the server. Reload the queue to see whether it was saved.',
  admin_only: 'You are no longer signed in as an admin.',
  not_signed_in: 'You have been signed out.',
}

/** What went wrong, in words. Server messages are fine on this screen. */
export function wordsFor(err: unknown) {
  if (!(err instanceof AdminError)) return 'That didn’t work. Reload the queue and try again.'
  return ERRORS[err.code] ?? err.detail ?? 'That didn’t work. Reload the queue and try again.'
}
