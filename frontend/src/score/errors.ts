// The website owns the wording of errors, matched by the server's code.
import { ApiError } from './api'

const WORDS: Record<string, string> = {
  unreachable: 'Can’t reach the machine. Check your signal and try again.',
  rate_limited: 'Too many tries in a row. Wait a few minutes, then try again.',
  daily_limit_reached: 'That’s today’s limit. Try again tomorrow.',
  clip_too_large: 'That clip is too big. Pick a shorter moment.',
  body_too_large: 'That clip is too big. Pick a shorter moment.',
  clip_too_long: 'That clip is too long. Pick a moment up to 60 seconds.',
  upload_missing: 'The upload didn’t finish. Resume it.',
  upload_failed: 'The upload stopped. Check your signal, then resume.',
  upload_expired: 'That upload expired. Pick the clip again.',
  local_copy_gone: 'This device no longer has the clip. Pick it again.',
  invalid_request: 'The machine couldn’t read that. Reload the page and try again.',
  not_found: 'There’s no block at this link.',
  sign_in_required: 'Sign in to feed the machine another clip. This one is up and waiting.',
}

const FALLBACK = 'Something broke on our side. Try again in a minute.'

export const errorWords = (err: unknown) => (err instanceof ApiError ? (WORDS[err.code] ?? FALLBACK) : FALLBACK)
