// Watch tests: real accounts, real small videos for the shared copies.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import ffmpegStatic from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';
import { createAuthHarness } from './auth.ts';
import { unique } from './app.ts';

const ffmpegPath = ffmpegStatic as unknown as string;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipchain-test-watch-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
const made = new Map<string, string>();

function make(name: string, args: string[]): string {
  if (!made.has(name)) {
    const file = path.join(dir, name);
    execFileSync(ffmpegPath, ['-v', 'error', '-y', ...args, file]);
    made.set(name, file);
  }
  return made.get(name);
}

// A large portrait-or-landscape "phone" video that says where and on what it was
// filmed. Calm: slow gradients.
const phoneClip = () => make('phone.mov', [
  '-f', 'lavfi', '-i', 'gradients=s=1920x1080:d=1:r=25:n=4:seed=7:speed=0.01', '-f', 'lavfi', '-i', 'sine=d=1',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
  '-metadata', 'location=+37.7749-122.4194/', '-metadata', 'com.apple.quicktime.location.ISO6709=+37.7749-122.4194/',
  '-metadata', 'com.apple.quicktime.make=Apple', '-metadata', 'com.apple.quicktime.model=iPhone 19',
  '-metadata', 'creation_time=2026-01-02T03:04:05Z', '-metadata:s:v:0', 'handler_name=MySecretPhone',
  '-movflags', '+faststart+use_metadata_tags',
]);

// A grey picture whose brightness is `expression` of the frame number N.
const lumClip = (name: string, expression: string, seconds = 3) => make(name, [
  '-f', 'lavfi', '-i', `color=black:s=320x180:r=30:d=${seconds},format=yuv420p,geq=lum='${expression}':cb=128:cr=128`,
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
]);

const probeJson = (file: string) => JSON.parse(execFileSync(ffprobeStatic.path, [
  '-v', 'error', '-show_format', '-show_streams', '-show_chapters', '-of', 'json', file,
]).toString());

const CONFIRMATIONS = { peopleAgreed: true, noPrivatePlaces: true, publicUntilTakenDown: true };

const CLAIM = {
  signature: 'Ada Example', work: 'My film of the comet.', name: 'Ada Example', address: '1 Sample Street, Sampletown',
  phone: '+1 555 0100', email: 'ada@example.org', goodFaith: true, accurate: true,
};

async function watchHarness(t, { sharingOpen = true, watchOpen = true, ...options }: any = {}) {
  const purged: string[] = [];
  const h = await createAuthHarness({
    ...options,
    tweak: (config) => {
      config.watch = {
        sharingOpen, watchOpen, sharesPerDay: 5,
        // Under a dot folder, as a checkout can be.
        localPublicDir: path.join(path.dirname(config.localObjectsDir), '.dot', 'public'),
      };
      config.limits.maxClipBytes = 20 * 1024 * 1024;
      config.limits.clipsPerWalletPerDay = 1000;
      options.tweak?.(config);
    },
    appOptions: { watchOptions: { purge: async (urls) => { purged.push(...urls); } }, ...options.appOptions },
  });
  t.after(() => h.close());

  // A signed-in person.
  async function person(handle: string | null = null) {
    const client = h.browser();
    const { userId } = await h.signInWallet(client);
    if (handle) await h.db.query('UPDATE users SET handle = $2 WHERE id = $1', [userId, handle]);
    return { client, userId };
  }
  async function admin() {
    const who = await person();
    await h.db.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [who.userId]);
    return who;
  }

  // A scored clip of `userId`, with a real video as its original.
  async function clip(userId: string, { scoreX10 = 80, file = phoneClip(), spec = {} }: any = {}) {
    const scored = await h.submit(unique({ scoreX10, ...spec }), null);
    const { rows: [row] } = await h.db.query(
      'UPDATE clips SET user_id = $2, demo = false, wallet_address = NULL WHERE id = $1 RETURNING storage_key', [scored.id, userId]);
    await h.storage.put(row.storage_key, file, 'video/mp4');
    return { id: scored.id as string, storageKey: row.storage_key as string };
  }

  const ask = (client, id: string, extra: object = {}) => client.post(`/api/clips/${id}/share`)
    .send({ title: 'A bright fireball', confirmations: CONFIRMATIONS, handle: `h${id.slice(0, 8)}`, ...extra });
  const approve = (boss, id: string) => boss.client.post(`/api/admin/sharing/${id}`).send({ decision: 'approve' });
  const idle = () => h.services().pipeline.idle();

  // Asked, approved, copied: live.
  async function share(owner, boss, options_: any = {}) {
    const made_ = await clip(owner.userId, options_);
    await ask(owner.client, made_.id, options_.extra).expect(202);
    await approve(boss, made_.id).expect(200);
    await idle();
    const { rows: [row] } = await h.db.query('SELECT * FROM shares WHERE clip_id = $1', [made_.id]);
    assert.equal(row.state, 'live', row.copy_error ?? 'not live');
    return { ...made_, row };
  }

  // A live share made straight in the database, for tests of the feed alone.
  async function liveRow({ userId = null, scoreX10 = 80, at = h.clock(), category = 'Weather', credit = null }: any) {
    const id = randomUUID();
    await h.db.query(
      `INSERT INTO clips (id, created_at, status, storage_key, content_type, size_bytes, user_id, score_x10, category,
         sha256, flashes, is_example, example_credit, example_licence, example_source)
       VALUES ($1, $2, 'scored', $3, 'video/mp4', 1, $4, $5, $6, $7, false, $8, $9, $10, $11)`,
      [id, at, `clips/${randomUUID()}.mp4`, userId, scoreX10, category, '0'.repeat(64),
        Boolean(credit), credit, credit && 'CC0', credit && 'https://example.org/clip'],
    );
    const watchId = randomUUID();
    await h.db.query(
      `INSERT INTO shares (clip_id, public_id, state, title, video_key, poster_key, requested_at, decided_at, live_at, rank_x10)
       VALUES ($1, $2, 'live', 'A clip', $3, $4, $5, $5, $5, $6)`,
      [id, watchId, `watch/${randomUUID()}.mp4`, `watch/${randomUUID()}.jpg`, at, scoreX10],
    );
    return { id, watchId };
  }

  const publicFile = (key: string) => path.join(h.config.watch.localPublicDir, key);
  const privateFile = (key: string) => path.join(h.config.localObjectsDir, key);
  const feed = async (client = h.browser(), query = '') => (await client.get(`/api/feed${query}`).expect(200)).body;
  // A copyright report needs its notice; a test about the notice gives its own.
  const report = (body: any) => h.browser().post('/api/reports').send({
    reason: 'other', details: 'Please look.', ...(body.reason === 'copyright' && { copyright: CLAIM }), ...body,
  });
  const audit = async () => (await h.db.query('SELECT actor, action, target, detail FROM audit_log ORDER BY id')).rows;

  return Object.assign(h, { purged, person, admin, clip, ask, approve, share, liveRow, idle, publicFile, privateFile, feed, report, audit });
}

// Filmed with the phone upright: stored sideways, with a note to turn it.
const uprightClip = () => {
  const flat = phoneClip();
  return make('upright.mov', ['-display_rotation', '90', '-i', flat, '-c', 'copy', '-map_metadata', '0', '-movflags', '+use_metadata_tags']);
};

export { watchHarness, uprightClip, phoneClip, lumClip, probeJson, CONFIRMATIONS, CLAIM };
