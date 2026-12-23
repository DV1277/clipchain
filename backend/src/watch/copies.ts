// The 'copy' job: the shared copy of an approved clip. A new 720p H.264 file
// that starts quickly and carries no metadata, and a poster frame. The share is
// live only once both are in the public store. Runs in the worker; it needs no
// payout key.
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { ffmpeg, inputArgs, threads } from '../scoring/media.ts';
import { probe } from '../scoring/fingerprint.ts';
import { still } from '../clips/video.ts';
import { detectFlashes } from './flashes.ts';
import { lockClip } from './lock.ts';

const MAX_ATTEMPTS = 3;
const MAX_COPY_BYTES = 200 * 1024 * 1024;
const SHORT_SIDE = 720;

// An approved share whose clip may still be shown.
const WANTED = `s.state = 'asked' AND s.decided_at IS NOT NULL
  AND c.status = 'scored' AND c.deleted_at IS NULL AND c.watch_hidden_at IS NULL`;
// Keeps the job open until the share is live or no longer wanted.
const COPY_OPEN = `SELECT 1 FROM shares s JOIN clips c ON c.id = s.clip_id WHERE s.clip_id = $2 AND ${WANTED}`;

// The input is a stranger's file. Only the first picture and sound streams are
// kept, re-encoded, with no metadata, chapters, captions or data streams: that
// is where a phone puts the location and the device.
async function makeCopy(input: string, output: string) {
  const side = SHORT_SIDE;
  await ffmpeg([
    ...threads, ...inputArgs(input),
    '-map', '0:V:0', '-map', '0:a:0?', '-sn', '-dn',
    // The second clears each stream's own tags: a handler name can be a device's.
    '-map_metadata', '-1', '-map_metadata:s', '-1', '-map_chapters', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact',
    // Square pixels, at most 720 on the short side, never enlarged, even sizes.
    '-vf', `scale=w='trunc(iw*if(gt(sar,0),sar,1)/2)*2':h='trunc(ih/2)*2',scale=w='if(gt(iw,ih),-2,min(${side},iw))':h='if(gt(iw,ih),min(${side},ih),-2)',setsar=1,format=yuv420p`,
    '-fpsmax', '60',
    '-c:v', 'libx264', ...threads, '-preset', 'veryfast', '-crf', '24', '-maxrate', '3000k', '-bufsize', '6000k', '-a53cc', '0',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
    '-movflags', '+faststart', '-write_tmcd', '0', '-f', 'mp4', '-y', output,
  ], { timeoutMs: 8 * 60_000, first: false });
}

function createCopies({ db, storage, files, config, clock, logger }) {
  const { publicStore } = files;

  const load = async (conn, clipId: string, lock = '') => (await conn.query(
    `SELECT s.*, c.storage_key, c.storage_deleted_at, c.flashes, c.score_x10, (${WANTED}) AS wanted
     FROM shares s JOIN clips c ON c.id = s.clip_id WHERE s.clip_id = $1 ${lock}`,
    [clipId],
  )).rows[0];

  // Back to the sharing queue, with the reason, for a person to look at.
  async function giveUp(clipId: string, why: string) {
    // A try that failed half way may have left a file in the public store.
    await files.removePublic(clipId);
    await db.query(
      `UPDATE shares SET decided_by = NULL, decided_at = NULL, copy_error = $2 WHERE clip_id = $1 AND state = 'asked'`,
      [clipId, why],
    );
  }

  async function run(job) {
    const clipId = job.clip_id;
    const before = await load(db, clipId);
    if (!before?.wanted) return;
    if (job.attempts > MAX_ATTEMPTS) return giveUp(clipId, `The shared copy could not be made after ${MAX_ATTEMPTS} tries.`);

    // A worker without the public bucket's settings would "publish" to its own
    // disk, and the share would be live with nothing to show.
    if (config.env === 'production' && config.s3?.bucket && publicStore.kind === 'local') {
      throw new Error('S3_PUBLIC_BUCKET is not set on this server.');
    }

    // Named before anything is written, so a retry writes the same objects and
    // a takedown knows what to delete.
    const { rows: [keys] } = await db.query(
      `UPDATE shares SET video_key = COALESCE(video_key, $2), poster_key = COALESCE(poster_key, $3)
       WHERE clip_id = $1 RETURNING video_key, poster_key`,
      [clipId, `watch/${randomUUID()}.mp4`, `watch/${randomUUID()}.jpg`],
    );

    const tmpName = `clip-${randomUUID()}`;
    const tmp = (suffix: string) => path.join(config.tmpDir, `${tmpName}${suffix}`);
    const [source, video, poster] = [tmp('-original'), tmp('-shared.mp4'), tmp('-shared.jpg')];
    try {
      await fs.promises.mkdir(config.tmpDir, { recursive: true });
      // The private master is there when a hidden clip is being put back.
      if (await storage.head(keys.video_key) && await storage.head(keys.poster_key)) {
        await storage.downloadTo(keys.video_key, video, MAX_COPY_BYTES);
        await storage.downloadTo(keys.poster_key, poster, MAX_COPY_BYTES);
      } else {
        if (before.storage_deleted_at || !await storage.head(before.storage_key)) {
          return await giveUp(clipId, 'The original video has been deleted.');
        }
        await storage.downloadTo(before.storage_key, source, config.limits.maxClipBytes);
        await makeCopy(source, video);
        await still(video, poster, (await probe(video)).durationSeconds);
        await storage.put(keys.video_key, video, 'video/mp4');
        await storage.put(keys.poster_key, poster, 'image/jpeg');
      }

      // Clips scored before there was a check, or where it failed. When in
      // doubt the clip is marked, which only means it waits for a tap.
      if (before.flashes === null) {
        const flashes = await detectFlashes(video).catch((err) => {
          logger.error(`[watch] could not check ${clipId} for flashing:`, err.message);
          return true;
        });
        await db.query('UPDATE clips SET flashes = $2 WHERE id = $1', [clipId, flashes]);
      }

      await publicStore.put(keys.video_key, video, 'video/mp4');
      await publicStore.put(keys.poster_key, poster, 'image/jpeg');
    } finally {
      await Promise.all([source, video, poster].map((file) => fs.promises.rm(file, { force: true })));
    }

    // Taken down, hidden or deleted while the copy was being made?
    const after = await db.transaction(async (tx) => {
      // The clip row first, in its own statement (see lockClip): then `wanted`
      // is read as it is now, not as it was before a wait.
      await lockClip(tx, clipId);
      const share = await load(tx, clipId, 'FOR UPDATE OF s');
      if (share?.wanted) {
        await tx.query(
          `UPDATE shares SET state = 'live', live_at = COALESCE(live_at, $2), rank_x10 = $3 WHERE clip_id = $1`,
          [clipId, clock(), share.score_x10],
        );
        return 'live';
      }
      // Another worker may have finished it first: then it stays.
      return share?.state === 'live' ? 'live' : share?.state;
    });
    if (after === 'live') return;
    if (after === 'asked') await files.removePublic(clipId);
    else {
      // The keys may have been forgotten by the takedown, so use our own.
      await publicStore.delete(keys.video_key);
      await publicStore.delete(keys.poster_key);
      await storage.delete(keys.video_key);
      await storage.delete(keys.poster_key);
    }
  }

  // Catches whatever a crash, a failed delete or an erased account left behind.
  async function sweep(enqueue: (clipId: string) => Promise<void>) {
    // The video of a deleted clip goes, and the words its owner wrote about it.
    await db.query(
      `UPDATE shares SET state = 'taken_down', title = NULL, place = NULL
       WHERE state <> 'taken_down' AND clip_id IN (SELECT id FROM clips WHERE deleted_at IS NOT NULL)`,
    );
    // So does one a person took down after a report.
    await db.query(
      `UPDATE shares SET state = 'taken_down'
       WHERE state <> 'taken_down' AND clip_id IN (SELECT id FROM clips WHERE watch_blocked_at IS NOT NULL)`,
    );
    const { rows: over } = await db.query(
      `SELECT clip_id FROM shares WHERE video_key IS NOT NULL AND state IN ('refused', 'taken_down')`,
    );
    for (const { clip_id } of over) await files.removeAll(clip_id);
    const { rows: hidden } = await db.query(
      `SELECT s.clip_id FROM shares s JOIN clips c ON c.id = s.clip_id
       WHERE s.video_key IS NOT NULL AND c.watch_hidden_at IS NOT NULL`,
    );
    for (const { clip_id } of hidden) await files.removePublic(clip_id);
    const { rows: waiting } = await db.query(
      `SELECT s.clip_id FROM shares s JOIN clips c ON c.id = s.clip_id
       WHERE ${WANTED} AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.kind = 'copy' AND j.clip_id = s.clip_id AND j.state <> 'done')`,
    );
    for (const { clip_id } of waiting) await enqueue(clip_id);
  }

  return { run, sweep };
}

export { createCopies, makeCopy, COPY_OPEN };
