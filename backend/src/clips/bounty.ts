import { bountyLamports, LAMPORTS_PER_SOL } from '../payout/formula.ts';

// A scored clip's bounty, with a sentence that explains it. Used for scores
// set by the models and for scores set by a person.
function payoutFor({ demo, scoreX10, example = false }, bounty) {
  // Examples in Watch belong to no one here, so nothing may be claimed on them.
  if (example) return { lamports: 0, reason: 'This is an example clip for Watch. Examples are never paid.' };
  const lamports = bountyLamports(scoreX10, bounty);
  const sol = lamports / LAMPORTS_PER_SOL;
  if (lamports === 0) {
    return { lamports: 0, reason: `Clips need a score of ${(bounty.minScoreX10 / 10).toFixed(1)} or higher to be paid.` };
  }
  if (demo) {
    return { lamports: 0, reason: `Demo clips are never paid. With a wallet, the bounty for this score would be ${sol} test SOL.` };
  }
  return { lamports, reason: `The bounty for this score is ${sol} test SOL.` };
}

export { payoutFor };
