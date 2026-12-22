// Imports an openly licensed example clip into Watch (see watch/examples.ts).
import path from 'path';
import { parseArgs } from 'util';
import config from '../config.ts';
import { getStorage } from '../storage/index.ts';
import { createPipeline } from '../clips/pipeline.ts';
import * as fingerprint from '../scoring/fingerprint.ts';
import * as scoring from '../scoring/index.ts';
import { finishExample, importExample } from '../watch/examples.ts';
import { openForCli } from './database.ts';

const USAGE = `Put an openly licensed clip in Watch, marked as an example.

  npm run example -- <file> --title "..." --credit "..." --licence "CC BY 4.0" \\
    --source <web address> [--kind Weather] [--place "..."]

The clip is scored like any other (with ANALYZER=live that calls the two AI
services and costs money), then its shared copy is made. You are the person who
approves it, so look at it first. Examples are never paid. The clips in
eval/manifest.csv are refused.

The database is the one in DATABASE_URL. Without it, the embedded PGlite
database is used, which only one process may open: stop the server first.`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(['title', 'credit', 'licence', 'source', 'kind', 'place'].map((name) => [name, { type: 'string' as const }])),
  });
  const [file] = positionals;
  if (!file) {
    console.log(USAGE);
    process.exitCode = 1;
    return;
  }
  // The copy has to end up where the website can fetch it.
  if (config.s3.bucket && !config.watch.publicBucket) throw new Error('Set S3_PUBLIC_BUCKET and PUBLIC_MEDIA_URL first.');
  const db = await openForCli();
  const storage = getStorage(config);
  const clock = () => new Date();
  // No work until there is something queued by us.
  const pipeline = createPipeline({ db, storage, analyzer: { ...fingerprint, ...scoring }, config, clock, logger: console, work: false });
  try {
    // npm runs scripts in backend/; the path is meant from where it was typed.
    const input = { ...values, file: path.resolve(process.env.INIT_CWD ?? '.', file) } as any;
    const id = await importExample({ db, storage, config, clock, pipeline }, input);
    pipeline.start();
    const result = await finishExample({ db, pipeline }, id);
    console.log(`Clip ${id}`);
    if (result.state === 'live') console.log(`In Watch with a score of ${(result.score_x10 / 10).toFixed(1)}.`);
    else if (result.status === 'needs_review') console.log('Held for review. Approve it with `npm run review` or in the admin queue, and it goes to Watch.');
    else {
      console.log(`Not in Watch: ${result.copy_error ?? result.message ?? result.status}`);
      process.exitCode = 1;
    }
  } finally {
    await pipeline.stop();
    await db.close();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
