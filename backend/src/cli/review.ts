import config from '../config.ts';
import { openDatabase } from '../db/index.ts';
import { getStorage } from '../storage/index.ts';
import { createReview } from '../clips/review.ts';
import { LAMPORTS_PER_SOL } from '../payout/formula.ts';
import { similarity, NEAR_DUPLICATE_THRESHOLD } from '../scoring/fingerprint.ts';

const USAGE = `Review clips that the AI models could not settle.

  npm run review -- list
  npm run review -- show <id>
  npm run review -- approve <id> <score>      score from 0.0 to 10.0
  npm run review -- reject <id> "<reason>"    the uploader sees the reason

Approving never sends money. The owner claims the bounty on the site.

The database is the one in DATABASE_URL. Without it, the embedded PGlite
database is used, which only one process may open at a time: stop the server
before running this tool, and start it again afterwards.`;

// Titles and model answers come from outside. Control characters in them could
// otherwise move the cursor or hide text in the reviewer's terminal.
const print = (value = '') => console.log(String(value).replace(/[^\P{Cc}\n]/gu, ' '));

function age(date) {
  const hours = Math.floor((Date.now() - new Date(date).getTime()) / 3_600_000);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} days`;
}

// The video is only the part that was scored. Where it was cut from is said for
// the record.
function kept(clip) {
  if (clip.trim_start === null || clip.trim_end === null) return 'the whole upload';
  const range = `${clip.trim_start.toFixed(1)} s to ${clip.trim_end.toFixed(1)} s of the upload`;
  return clip.trim_applied ? `${range}. The rest has been deleted.` : range;
}

function printSummary(clip) {
  print(`${clip.id}  ${clip.title ?? '(no title)'}`);
  print(`  wallet  ${clip.wallet_address ?? '(none yet)'}`);
  print(`  age     ${age(clip.created_at)}`);
  print(`  video   ${kept(clip)}`);
  for (const m of clip.receipt?.models || []) {
    print(`  ${m.provider}: ${m.eventType} | ${m.frequencyClass} | ${Math.round(m.confidence * 100)}% sure | ${m.authenticity}`);
    print(`    ${m.description}`);
  }
  print(`  reason  ${clip.message}`);
}

const commands: Record<string, (review: ReturnType<typeof createReview>, ...args: string[]) => Promise<void>> = {
  async list(review) {
    const clips = await review.list();
    if (!clips.length) print('No clips are waiting for review.');
    for (const clip of clips) {
      printSummary(clip);
      print();
    }
  },

  async show(review, id) {
    const { clip, video } = await review.show(id);
    printSummary(clip);
    print(`  status  ${clip.status}`);
    print(`  sha256  ${clip.sha256}`);
    print(`\nReceipt:\n${JSON.stringify(clip.receipt, null, 2)}\n`);
    if (!video) print('Video: deleted.');
    else if (video.path) print(`Video: ${video.path}`);
    else print(`Video (private link, works for ${video.expiresInSeconds / 60} minutes):\n${video.url}`);
  },

  async approve(review, id, score) {
    const clip = await review.approve(id, score);
    print(`Approved with a score of ${(clip.score_x10 / 10).toFixed(1)}. ${clip.payout_lamports > 0
      ? `The owner can now claim ${clip.payout_lamports / LAMPORTS_PER_SOL} SOL.`
      : clip.payout_reason}`);
  },

  async reject(review, id, ...reason) {
    await review.reject(id, reason.join(' '));
    print('Rejected. The uploader sees your reason.');
  },
};

// Two processes on one PGlite folder can corrupt it, and PGlite does not check.
// This catches the common case, a server running on the configured port.
async function refuseIfServerIsRunning() {
  const health = await fetch(`http://localhost:${config.port}/api/health`, { signal: AbortSignal.timeout(2000) })
    .then((res) => res.json() as Promise<{ payoutMode?: string }>).catch(() => null);
  if (health?.payoutMode) {
    throw new Error('The server is running and uses the embedded database, which only one process may open. Stop the server first.');
  }
}

async function main([name, ...args]: string[]) {
  if (!Object.hasOwn(commands, name ?? '')) {
    print(USAGE);
    if (name && name !== 'help') process.exitCode = 1;
    return;
  }
  if (!config.databaseUrl) await refuseIfServerIsRunning();
  const db = await openDatabase(config);
  try {
    const matcher = { similarity, threshold: NEAR_DUPLICATE_THRESHOLD };
    await commands[name](createReview({ db, storage: getStorage(config), config, matcher }), ...args);
  } finally {
    await db.close();
  }
}

main(process.argv.slice(2)).catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
