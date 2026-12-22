// What each way a clip can end says. The table is OVERHAUL.md section 5.4.
import type { ApiConfig, Receipt } from '@shared/api.ts'
import type { FlowClip } from '@shared/flow.ts'
import { bountyLamports, LAMPORTS_PER_SOL } from '@shared/bounty.ts'
import { classOfScore } from '@shared/rarity.ts'
import { capitalise } from '@/lib/text'

export type Tone = 'common' | 'uncommon' | 'rare' | 'extreme' | 'once' | 'held' | 'seen' | 'bad' | 'eaten'
export type Action = 'claim' | 'another' | 'notify' | 'retry' | 'chain' | 'file' | 'resume'

export interface VerdictCopy {
  tone: Tone
  /** "8.0", or null for the ways a clip ends without a score. */
  score: string | null
  /** The level name, or the big line. */
  big: string
  plain: string
  action: Action
  button: string
  /** Test SOL waiting on this block; 0 when it pays nothing. */
  bounty: number
}

const LOW = 'People film this a lot, so there’s no bounty. Bounties start at 6.0.'

export function levelOf(score: number) {
  const level = classOfScore(score)
  return { ...level, tone: (level.id === 'once_in_a_lifetime' ? 'once' : level.id) as Tone }
}

/** Judge 1 is whichever model the receipt lists first. Names stay in technical details. */
export const judgeNumber = (receipt: Receipt, provider: string) => (receipt.models[0]?.provider === provider ? 1 : 2)

export function anonymise(text: string, receipt: Receipt | null) {
  const judge = (provider: string) => (receipt ? `Judge ${judgeNumber(receipt, provider)}` : 'a judge')
  return capitalise(
    text
      .replace(/\b(?:Google )?Gemini\b/g, judge('gemini'))
      .replace(/\bTwelve ?Labs\b/g, judge('twelvelabs'))
      .replace(/\b(?:two )?(?:AI )?models\b/g, (m) => (m.startsWith('two') ? 'two judges' : 'judges'))
      .replace(/\bAI model\b/g, 'judge'),
  )
}

/** The reviewer's own words, without the server's preamble. */
const reviewReason = (message: string | null) => message?.replace(/^A person .*?Reason:\s*/s, '').trim() ?? ''

export const titleOf = (clip: FlowClip) => clip.title ?? clip.receipt?.models[0]?.eventType ?? null

/** What happened, then what the level means. */
export function sentence(clip: FlowClip, score: number) {
  const event = titleOf(clip)?.replace(/[.!?\s]+$/, '')
  const meaning = `${capitalise(levelOf(score).plain)}.`
  return event ? `${capitalise(event)}. ${meaning}` : meaning
}

export function verdictOf(clip: FlowClip, config: ApiConfig): VerdictCopy | null {
  const none = { score: null, bounty: 0 }
  switch (clip.status) {
    case 'processing':
      return null
    case 'scored': {
      const value = clip.score ?? 0
      const level = levelOf(value)
      const base = { tone: level.tone, score: value.toFixed(1), big: level.label }
      if (value < config.minScore) return { ...base, plain: LOW, action: 'another', button: 'Feed it another', bounty: 0 }
      const lamports = clip.demo
        ? 0
        : clip.payout?.lamports ||
          bountyLamports(Math.round(value * 10), {
            coefficientLamports: Math.round(config.coefficientSol * LAMPORTS_PER_SOL),
            minScoreX10: Math.round(config.minScore * 10),
            maxPayoutLamports: Math.round(config.maxPayoutSol * LAMPORTS_PER_SOL),
          })
      const bounty = clip.claim ? clip.claim.sol : lamports / LAMPORTS_PER_SOL
      return { ...base, plain: sentence(clip, value), action: 'claim', button: 'Claim it', bounty }
    }
    case 'needs_review': {
      if (clip.receipt?.agreement === 'single') {
        return {
          ...none,
          tone: 'held',
          big: 'Half a verdict',
          plain: 'One judge didn’t answer, and a score needs both. Nothing is wrong with your clip.',
          action: 'retry',
          button: 'Try again',
        }
      }
      const agreed = clip.receipt?.agreement === 'exact' || clip.receipt?.agreement === 'adjacent'
      return {
        ...none,
        tone: 'held',
        // Judges who agree on the level can still doubt the footage.
        big: agreed ? 'Needs a second look' : 'Too close to call',
        plain: agreed
          ? 'The judges weren’t sure this is original footage. A person is checking it.'
          : 'The two judges disagreed. A person is checking it.',
        action: 'notify',
        button: 'Tell me when it’s decided',
      }
    }
    case 'rejected': {
      const reason = reviewReason(clip.message)
      return {
        ...none,
        tone: 'bad',
        big: 'Not this one',
        plain: `A person checked this clip.${reason ? ` ${reason}` : ''}`,
        action: 'another',
        button: 'Feed it another',
      }
    }
    case 'duplicate':
      return {
        ...none,
        tone: 'seen',
        big: 'Seen it before',
        plain: 'Each clip can be scored once. If the first one was yours, it’s in your chain.',
        action: 'chain',
        button: 'Go to your chain',
      }
    case 'unscorable':
      return {
        ...none,
        tone: 'bad',
        big: 'Couldn’t read it',
        plain: `This is not a low score.${clip.message ? ` ${anonymise(clip.message, clip.receipt)}` : ''}`,
        action: 'file',
        button: 'Try another file',
      }
    case 'awaiting_upload':
      return { ...none, tone: 'eaten', big: 'Half eaten', plain: 'The upload stopped. Pick up where it left off.', action: 'resume', button: 'Resume' }
    default:
      return {
        ...none,
        tone: 'bad',
        big: 'We broke',
        plain: 'That’s on us. Your clip wasn’t scored and nothing counts against you.',
        action: 'retry',
        button: 'Try again',
      }
  }
}
