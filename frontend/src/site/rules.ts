// The numbers the site quotes about bounties, worked out with the same maths the
// program uses. The values are the defaults in backend/src/config.ts; keep the
// two in step.
import { bountyLamports, LAMPORTS_PER_SOL } from '@shared/bounty'
import { CLASSES } from '@shared/rarity'

export const RULES = {
  coefficientLamports: 1_000_000,
  minScoreX10: 60,
  maxPayoutLamports: 100_000_000,
}
/** Across everyone, per day. */
export const DAILY_CAP_SOL = 1
export const RETENTION_DAYS = 30
export const MAX_CLIP_SECONDS = 60
export const MAX_CLIP_MB = 100

export const score = (x10: number) => (x10 / 10).toFixed(1)
/** The bounty for a score in tenths, in test SOL. */
export const bounty = (x10: number) => bountyLamports(x10, RULES) / LAMPORTS_PER_SOL
/** Short form for cards: at most three decimals, no trailing zeros. */
export const short = (sol: number) => String(Number(sol.toFixed(3)))

export const LEVELS = CLASSES.map((c) => ({ ...c, from: c.low / 10, to: c.high / 10 }))
export const REPO_URL = 'https://github.com/DV1277/clipchain'
export const PAYOUT_TX_URL =
  'https://explorer.solana.com/tx/4G2HzkvhJGU1aBR5smFRnUh28edUxaz7G55YJREK1ZpJBmcfXubU7WZDkZwze2QoidjsAqkScLQ4jVnr6KmxQfU9?cluster=devnet'
