// The website owns the wording of errors, matched by the server's code.
import { ApiError } from '@/score/api'

const WORDS: Record<string, string> = {
  unreachable: 'Can’t reach Clipchain. Check your signal and try again.',
  rate_limited: 'Too many tries in a row. Wait a few minutes, then try again.',
  not_signed_in: 'You’ve been signed out. Sign in again.',
  sign_in_required: 'Sign in first, then try again.',
  nonce_expired: 'That took too long. Tap your wallet again.',
  join_expired: 'That took too long. Sign with the wallet again.',
  wrong_domain: 'Your wallet signed for a different website, so nothing happened. Reload and try again.',
  wrong_network: 'Switch your wallet to Devnet, then try again.',
  invalid_message: 'That signature didn’t check out. Try again.',
  bad_signature: 'That signature didn’t check out. Try again.',
  no_account: 'That wallet didn’t share an address. Unlock it and try again.',
  cannot_sign: 'That wallet can’t sign messages here. Try another one.',
  INVALID_OTP: 'That code isn’t right. Check it and try again.',
  OTP_EXPIRED: 'That code is too old. Send a new one.',
  TOO_MANY_ATTEMPTS: 'Too many wrong tries. Send a new code.',
  too_many_codes: 'Too many codes for this address. Try again in an hour.',
  INVALID_EMAIL: 'That email address can’t be used.',
  SESSION_NOT_FRESH: 'Sign out and back in, then add it.',
  handle_invalid: 'Use 3 to 20 characters: a to z, 0 to 9 and _.',
  handle_taken: 'That handle is taken. Try another.',
  last_sign_in_method: 'This is your only way to sign in. Add another one first.',
  not_found: 'That’s already gone. Reload the page.',
  clip_busy: 'The machine is still on this one. Try again in a minute.',
  delete_unavailable: 'This can’t be deleted right now. Please try again in a few days.',
  wallet_not_verified: 'That wallet isn’t on your account yet. Add it first.',
  not_eligible: 'This block has no bounty to claim.',
  already_claimed: 'This one has already been claimed.',
  clip_blocked: 'This clip was taken down after a report, so its bounty can’t be claimed.',
  daily_cap_reached: 'Today’s bounties are all sent, so nothing was sent to you. Try again tomorrow.',
  payout_unavailable: 'Payouts are off right now. Nothing was sent. Try again later.',
  handoff_not_found: 'This link doesn’t work. Make a new one on the other screen.',
  handoff_expired: 'This link has expired. Make a new one on the other screen.',
  handoff_used: 'This link has already been used.',
}

export const CANCELLED = 'Cancelled. Try again when you’re ready.'

export const wordsFor = (err: unknown) =>
  (err instanceof ApiError && WORDS[err.code]) || 'Something broke on our side. Try again in a minute.'
