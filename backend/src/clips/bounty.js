const { bountyLamports, LAMPORTS_PER_SOL } = require('../payout/formula');

// What a scored clip earns, with a sentence that explains it. Used for scores
// set by the models and for scores set by a person.
function payoutFor({ demo, scoreX10 }, bounty) {
  const lamports = bountyLamports(scoreX10, bounty);
  const sol = lamports / LAMPORTS_PER_SOL;
  if (lamports === 0) {
    return { lamports: 0, reason: `Clips need a score of ${(bounty.minScoreX10 / 10).toFixed(1)} or higher to be paid.` };
  }
  if (demo) {
    return { lamports: 0, reason: `Demo clips are never paid. With a wallet, this score would earn ${sol} SOL.` };
  }
  return { lamports, reason: `This score earns ${sol} SOL.` };
}

module.exports = { payoutFor };
