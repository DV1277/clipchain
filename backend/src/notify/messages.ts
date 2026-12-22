// The words of the three notifications. Short, plain, nothing promotional, and
// no model names.
import { classOfScore } from '../../../shared/rarity.ts';
import { LAMPORTS_PER_SOL } from '../payout/formula.ts';
import type { Kind } from './outbox.ts';

interface Message { title: string; body: string }

const scoreOf = (clip) => (clip.score_x10 / 10).toFixed(1);

function scoreReady(clip): Message {
  switch (clip.status) {
    case 'scored': {
      const score = clip.score_x10 / 10;
      return {
        title: `${scoreOf(clip)} ${classOfScore(score).label}`,
        body: Number(clip.payout_lamports) > 0 ? 'Your clip is scored. There’s a bounty to claim.' : 'Your clip is scored. No bounty this time.',
      };
    }
    case 'needs_review':
      return clip.receipt?.agreement === 'single'
        ? { title: 'Half a verdict', body: 'One judge didn’t answer. Open it to try again.' }
        : { title: 'A person is checking it', body: 'The machine couldn’t settle your clip.' };
    case 'duplicate':
      return { title: 'Seen it before', body: 'Each clip can be scored once.' };
    case 'unscorable':
      return { title: 'Couldn’t read it', body: 'This is not a low score. Open it to see what went wrong.' };
    default:
      return { title: 'We broke', body: 'Your clip wasn’t scored. Nothing counts against you.' };
  }
}

function decided(clip): Message {
  return clip.status === 'scored'
    ? { title: 'A person decided', body: `Your clip got ${scoreOf(clip)}, ${classOfScore(clip.score_x10 / 10).label}.` }
    : { title: 'A person decided', body: 'Your clip was not accepted. Open it to see why.' };
}

function bountySent(lamports: number): Message {
  return { title: 'Bounty sent', body: `${lamports / LAMPORTS_PER_SOL} test SOL is in your wallet. No cash value.` };
}

// Null when there is nothing true left to say.
function messageFor(kind: Kind, clip, claim): Message | null {
  if (kind === 'score_ready') return clip.status === 'processing' || clip.status === 'awaiting_upload' ? null : scoreReady(clip);
  if (kind === 'decided') return ['scored', 'rejected'].includes(clip.status) ? decided(clip) : null;
  return claim?.status === 'confirmed' ? bountySent(Number(claim.lamports)) : null;
}

export { messageFor };
