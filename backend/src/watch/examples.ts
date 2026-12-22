// Openly licensed clips that fill the first feed. Imported from the command
// line, scored like any clip (so there is a score to guess), credited, marked
// as examples and never paid.
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { CATEGORIES, EXTENSIONS, invalid, oneOf, text } from '../lib/validate.ts';
import { initialStages } from '../clips/view.ts';
import { DAY_MS } from '../clips/retention.ts';
import { sha256File } from '../scoring/fingerprint.ts';
import { record } from './audit.ts';
import { MANIFEST, inEvalSet } from './manifest.ts';

interface ExampleInput {
  file: string; title: string; credit: string; licence: string; source: string; kind?: string; place?: string;
}

// Stores the file and queues it: scoring now, the shared copy after that. The
// person running this has approved it.
async function importExample({ db, storage, config, clock, pipeline, manifest = MANIFEST }, input: ExampleInput): Promise<string> {
  const title = text(input.title, '--title', { max: 120, required: true });
  const credit = text(input.credit, '--credit', { max: 120, required: true });
  const licence = text(input.licence, '--licence', { max: 60, required: true });
  const source = text(input.source, '--source', { max: 500, required: true });
  if (!/^https?:\/\/\S+$/.test(source)) throw invalid('--source must be the web address the clip came from.');
  const category = input.kind === undefined ? null : oneOf(input.kind, '--kind', CATEGORIES);
  const place = text(input.place, '--place', { max: 80 });

  const extension = path.extname(input.file ?? '').slice(1).toLowerCase();
  const contentType = Object.keys(EXTENSIONS).find((type) => EXTENSIONS[type] === extension);
  if (!contentType) throw invalid('The file must be an .mp4, .mov or .webm video.');
  const { size } = await fs.promises.stat(input.file);
  if (!size || size > config.limits.maxClipBytes) throw invalid(`The file must be between 1 byte and ${config.limits.maxClipBytes} bytes.`);
  if (inEvalSet({ sha256: await sha256File(input.file), source }, manifest)) {
    throw invalid('This is one of the clips scoring is tested on (eval/manifest.csv). Those must never appear in Watch.');
  }

  const id = randomUUID();
  const key = `clips/${randomUUID()}.${extension}`;
  await storage.put(key, input.file, contentType);
  await db.transaction(async (tx) => {
    const now = clock();
    await tx.query(
      `INSERT INTO clips (id, created_at, status, stages, storage_key, content_type, size_bytes, title, title_source,
         category, consented_at, delete_after, is_example, example_credit, example_licence, example_source)
       VALUES ($1, $2, 'processing', $3::jsonb, $4, $5, $6, $7, 'owner', $8, $2, $9, true, $10, $11, $12)`,
      [id, now, JSON.stringify(initialStages()), key, contentType, size, title, category,
        new Date(now.getTime() + config.limits.retentionDays * DAY_MS), credit, licence, source],
    );
    await tx.query(
      `INSERT INTO shares (clip_id, public_id, state, title, place, requested_by, requested_at, decided_by, decided_at)
       VALUES ($1, $2, 'asked', $3, $4, 'cli', $5, 'cli', $5)`,
      [id, randomUUID(), title, place, now],
    );
    await record(tx, { actor: 'cli', action: 'example_imported', target: id, at: now });
    await pipeline.enqueue(id, tx);
  });
  return id;
}

// Scores it, then makes its shared copy. Returns where it ended up.
async function finishExample({ db, pipeline }, id: string) {
  const load = async () => (await db.query(
    `SELECT c.status, c.score_x10, c.message, s.state, s.copy_error FROM clips c JOIN shares s ON s.clip_id = c.id WHERE c.id = $1`,
    [id],
  )).rows[0];
  pipeline.kick();
  await pipeline.idle();
  let result = await load();
  if (result.status === 'scored') {
    await pipeline.enqueue(id, db, 'copy');
    await pipeline.idle();
    result = await load();
  } else if (!['needs_review', 'processing'].includes(result.status)) {
    // A duplicate or an unreadable file will never have a score.
    await db.query(`UPDATE shares SET state = 'taken_down' WHERE clip_id = $1`, [id]);
  }
  return result;
}

export { importExample, finishExample };
