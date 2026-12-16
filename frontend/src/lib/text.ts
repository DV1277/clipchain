import { ApiError, Clip, FrequencyClass, ModelReading } from './api'

// Ranges and meanings match backend/src/scoring/baselines.js, which is what the
// models are told. Change both together.
export const CLASSES: { id: FrequencyClass; name: string; from: number; to: number; meaning: string }[] = [
  { id: 'common', name: 'Common', from: 0, to: 4.9, meaning: 'most people could film this any day by going to the right place' },
  { id: 'uncommon', name: 'Uncommon', from: 5, to: 6.9, meaning: 'it happens regularly, but takes some luck, timing or travel to film' },
  { id: 'rare', name: 'Rare', from: 7, to: 8.4, meaning: 'few people ever film this' },
  { id: 'extreme', name: 'Extreme', from: 8.5, to: 9.4, meaning: 'only a handful of good recordings are thought to appear in a typical year' },
  { id: 'once_in_a_lifetime', name: 'Once in a lifetime', from: 9.5, to: 10, meaning: 'recorded only a few times ever, or once in decades' },
]

export const classOf = (score: number) =>
  [...CLASSES].reverse().find((c) => score >= c.from) ?? CLASSES[0]

export const className = (id: string) => CLASSES.find((c) => c.id === id)?.name ?? id

export const providerName = (p: string) =>
  p === 'gemini' ? 'Google Gemini' : p === 'twelvelabs' ? 'TwelveLabs' : p

export const scoreColor = (score: number) =>
  score >= 8.5 ? '#86c74a' : score >= 7 ? '#fb923c' : score >= 5 ? '#facc15' : '#c6cbd4'

export const formatSol = (sol: number) =>
  sol.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 })

export const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`

export const percent = (fraction: number) => `${Math.round(fraction * 100)}%`

export const shortAddress = (a: string) => `${a.slice(0, 4)}...${a.slice(-4)}`

const lowerFirst = (s: string) =>
  // Leave acronyms and names such as "ISS transit" alone.
  /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s

function saw(m: ModelReading) {
  return `"${lowerFirst(m.eventType)}"`
}

/** Two or three sentences a stranger can read to learn where the score came from. */
export function explainScore(clip: Clip): string {
  const { receipt, score } = clip
  if (!receipt || score === null) return ''
  const overall = classOf(score)
  const tail = `${overall.name} means ${overall.meaning}.`
  if (receipt.review) {
    return `The AI models could not settle this clip on their own, so a person watched it and set the score. ${tail}`
  }
  const [a, b] = receipt.models
  if (a && b) {
    const sameEvent = a.eventType.trim().toLowerCase() === b.eventType.trim().toLowerCase()
    const [first, second] = [providerName(a.provider), providerName(b.provider)]
    const events = sameEvent ? `Both saw ${saw(a)}.` : `${first} saw ${saw(a)}; ${second} saw ${saw(b)}.`
    const [rateA, rateB] = [a, b].map((m) => className(m.frequencyClass).toLowerCase())
    const ratings =
      rateA === rateB ? `Both rated it ${rateA}.` : `${first} rated it ${rateA} and ${second} rated it ${rateB}.`
    return `Two AI models watched this clip separately. ${events} ${ratings} ${tail}`
  }
  if (a) {
    const name = className(a.frequencyClass).toLowerCase()
    return `${providerName(a.provider)} saw ${saw(a)} and rated it ${name}. The other model gave no answer, so this score rests on one opinion. ${tail}`
  }
  return tail
}

const CLAIM_ERRORS: Record<string, string> = {
  not_eligible:
    'This clip does not qualify for a payout. Only original clips that reach the minimum score can be claimed.',
  wallet_mismatch:
    'This wallet did not submit the clip. Switch to the wallet you used when you uploaded it, then claim again.',
  bad_signature:
    'The signature did not match the connected wallet. Claim again and approve it with the same account.',
  challenge_expired: 'The claim request expired before it was signed. Press claim again to get a new one.',
  already_claimed: 'The bounty for this clip was already claimed. Each clip pays once.',
  daily_cap_reached:
    'The daily payout limit has been reached. Nothing was sent and your score is saved. Come back to this receipt tomorrow to claim.',
  payout_unavailable:
    'Payouts are not available right now. Nothing was sent and your score is saved. Come back to this receipt later to claim.',
}

export function errorText(err: unknown): string {
  if (err instanceof ApiError) return CLAIM_ERRORS[err.code] ?? err.message
  return 'Something went wrong. Try again.'
}

/** Wallets report a refusal in different ways: code 4001, or only in the text. */
export function isUserRejection(err: unknown): boolean {
  const e = err as { code?: number; message?: string; name?: string; error?: { code?: number } } | null
  return (
    e?.code === 4001 ||
    e?.error?.code === 4001 ||
    /reject|cancel|denied|declin|closed/i.test(`${e?.name} ${e?.message}`)
  )
}
