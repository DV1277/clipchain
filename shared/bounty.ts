// Single source of truth for the bounty maths. The Anchor program in onchain/
// implements the same integer formula; keep the two in step.
//
//   lamports = floor(scoreX10^2 * coefficientLamports / 100)
//
// With the default coefficient (0.001 SOL) a 9.0 clip pays 0.081 SOL.

export const LAMPORTS_PER_SOL = 1_000_000_000;

export interface BountyRules {
  coefficientLamports: number;
  minScoreX10: number;
  maxPayoutLamports: number;
}

export function bountyLamports(scoreX10: number, { coefficientLamports, minScoreX10, maxPayoutLamports }: BountyRules): number {
  if (!Number.isInteger(scoreX10) || scoreX10 < 0 || scoreX10 > 100) {
    throw new RangeError(`scoreX10 must be an integer from 0 to 100, got ${scoreX10}`);
  }
  if (scoreX10 < minScoreX10) return 0;
  const raw = (BigInt(scoreX10) * BigInt(scoreX10) * BigInt(coefficientLamports)) / 100n;
  const capped = raw > BigInt(maxPayoutLamports) ? BigInt(maxPayoutLamports) : raw;
  return Number(capped);
}
