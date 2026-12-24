import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createHash, randomBytes } from 'crypto';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import request from 'supertest';
import type { Response } from 'supertest';
import { Keypair } from '@solana/web3.js';
import { openDatabase } from '../../src/db/index.ts';
import { openTestDatabase } from './db.ts';
import { migrate } from '../../src/db/migrate.ts';
import { createLocalStorage } from '../../src/storage/local.ts';
import { createApp } from '../../src/app.ts';
import { formatSiwsMessage } from '../../../shared/account.ts';

const ORIGIN = 'http://localhost:3000';

// Watch tests add `watch` in their tweak.
type WatchConfig = { sharingOpen: boolean; watchOpen: boolean; sharesPerDay: number; localPublicDir?: string };

const baseConfig = (root: string) => ({
  env: 'test',
  frontendUrl: ORIGIN,
  publicApiUrl: 'http://api.test',
  localObjectsDir: path.join(root, 'objects'),
  tmpDir: path.join(root, 'tmp'),
  uploads: { partBytes: 8 * 1024 * 1024, linkSeconds: 3600 },
  analyzer: { kind: 'live', fakeDelayMs: 0 },
  // Fixed, so a session outlives h.restart().
  auth: { secret: 'test-secret-that-is-long-enough-0123456789' },
  solana: { cluster: 'devnet', payoutMode: 'treasury', programId: null },
  bounty: { coefficientLamports: 1_000_000, minScoreX10: 60, maxPayoutLamports: 100_000_000, dailyCapLamports: 1_000_000_000 },
  limits: {
    maxClipBytes: 1000, maxClipSeconds: 60, clipsPerWalletPerDay: 100, clipsPerIpPerDay: 100, clipsPerDayTotal: 1000, retentionDays: 30,
    clipsBeforeSignIn: 1, clipsPerIpBeforeSignIn: 2,
  },
});

function testConfig(root: string) {
  const config: ReturnType<typeof baseConfig> & { watch?: WatchConfig } = baseConfig(root);
  return config;
}

// A logger with only the methods a test cares about. The server's code calls
// no others, and skips `warn` when there is none.
const stubLogger = (methods: Partial<Console> = {}) => ({ error() {}, ...methods }) as Console;

// The uploaded "video" is a small JSON file that says how it should be
// analysed, so each test controls the result through its content.
const readSpec = (filePath) => JSON.parse(fs.readFileSync(filePath, 'utf8'));
function fakeAnalyzer() {
  const analyzer = {
    calls: 0,
    // Set to hold every analysis until it resolves.
    gate: null as Promise<unknown> | null,
    NEAR_DUPLICATE_THRESHOLD: 0.9,
    async probe(filePath) {
      try {
        return { durationSeconds: readSpec(filePath).seconds ?? 10, width: 1, height: 1, videoCodec: 'h264' };
      } catch {
        throw Object.assign(new Error('bad file'), { code: 'not_a_video' });
      }
    },
    sha256File: async (filePath) => createHash('sha256').update(fs.readFileSync(filePath)).digest('hex'),
    frameHashes: async (filePath) => readSpec(filePath).frames ?? [randomBytes(8).toString('hex')],
    similarity: (a, b) => a.filter((hash) => b.includes(hash)).length / Math.max(a.length, b.length),
    async analyzeClip({ filePath, onStage }) {
      analyzer.calls += 1;
      const spec = readSpec(filePath);
      onStage('gemini', 'running');
      if (analyzer.gate) await analyzer.gate;
      if (spec.crash) throw new Error('boom');
      const outcome = spec.outcome ?? 'scored';
      onStage('gemini', outcome === 'scored' ? 'done' : 'error');
      return {
        outcome,
        scoreX10: outcome === 'scored' ? spec.scoreX10 ?? 90 : null,
        receipt: outcome === 'unscorable' ? null : {
          scoringVersion: 'test', models: [], agreement: spec.agreement ?? (outcome === 'scored' ? 'exact' : 'conflict'), steps: [], scoreX10: null, score: null,
        },
        message: outcome === 'scored' ? null : 'The models could not score this clip.',
      };
    },
  };
  return analyzer;
}

// Stands in for ffmpeg's cut and still frame, on the same JSON "videos". A cut
// keeps the description and changes the length and, so the hash, the bytes.
function fakeVideo() {
  const video = {
    cuts: [],
    stills: 0,
    async trim(filePath, { start, end }, info, outputBase) {
      video.cuts.push({ start, end });
      const output = `${outputBase}.mp4`;
      fs.writeFileSync(output, JSON.stringify({ ...readSpec(filePath), seconds: end - start, cut: [start, end] }));
      return output;
    },
    async still(_input, output) {
      video.stills += 1;
      fs.writeFileSync(output, 'a jpeg');
    },
  };
  return video;
}

// Stands in for Solana. `landed` is the ledger: what was really paid.
function fakeDriver() {
  const driver = {
    mode: 'treasury',
    prepared: [],
    landed: [],
    states: new Map(),
    onSubmit: 'confirmed',
    // Set to make preparing fail, or to step in before a payment is sent.
    prepareError: null as Error | null,
    beforeSubmit: null as ((signature: string) => unknown) | null,
    address: () => 'TreasuryAddress',
    balanceLamports: async () => 1e9,
    async prepare(payment) {
      if (driver.prepareError) throw driver.prepareError;
      const signature = `sig-${driver.prepared.length + 1}`;
      driver.prepared.push({ ...payment, signature });
      return { signature, rawTransaction: payment, lastValidBlockHeight: 100 };
    },
    async submit({ signature, rawTransaction }) {
      if (driver.beforeSubmit) await driver.beforeSubmit(signature);
      driver.states.set(signature, driver.onSubmit);
      if (driver.onSubmit === 'confirmed') driver.landed.push({ signature, ...rawTransaction });
    },
    status: async ({ signature }) => driver.states.get(signature) ?? 'pending',
  };
  return driver;
}

// Sends when awaited, and checks .expect(status), like a supertest request. For
// helpers that have something to do before they can send.
type Pending = PromiseLike<Response> & { expect(status: number): Pending };

function later(send: () => Promise<Response>): Pending {
  let expected: number | null = null;
  let sent: Promise<Response>;
  const run = () => (sent ??= send().then((res) => {
    if (expected !== null) assert.equal(res.status, expected, `expected ${expected}, got ${res.status} ${JSON.stringify(res.body)}`);
    return res;
  }));
  const pending: Pending = {
    expect(status) { expected = status; return pending; },
    then: (done, failed) => run().then(done, failed),
  };
  return pending;
}

// Local storage, but a test may swap in a bucket's kind of viewing link.
type TestStorage = Omit<ReturnType<typeof createLocalStorage>, 'presignGet'> & {
  presignGet(key: string): Promise<{ path?: string; url?: string; expiresInSeconds?: number }>;
};

// `analyzer` and `video` replace the fakes, for tests with real video files.
type Options = { rateLimits?: boolean; tweak?: (config: any) => void; work?: boolean; testUserHeader?: boolean; appOptions?: object; analyzer?: any; video?: any };

async function createHarness({ rateLimits = false, tweak = null, work = true, testUserHeader = false, appOptions = {}, ...replace }: Options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'clipchain-test-'));
  const config = testConfig(root);
  if (tweak) tweak(config);
  const db = await openTestDatabase();
  await migrate(db);
  const storage: TestStorage = createLocalStorage(config);
  const analyzer = replace.analyzer ?? fakeAnalyzer();
  const video = 'video' in replace ? replace.video : fakeVideo();
  const driver = fakeDriver();
  const time = { offset: 0 };
  const clock = () => new Date(Date.now() + time.offset);
  const build = () => createApp({
    config, db, storage, analyzer, payoutDriver: driver, clock, rateLimits, testUserHeader, logger: stubLogger(),
    claimOptions: { confirmWaitMs: 60, pollMs: 5 }, pipelineOptions: { pollMs: 0, work, ...(video && { video }) },
    ...appOptions,
  });
  const as = (user) => (user ? { 'X-Test-User': user } : {});
  const accounts = new Map<string, Promise<{ userId: string; cookie: string }>>();
  // The path and query of a link the server gave out.
  const local = (url) => { const { pathname, search } = new URL(url); return pathname + search; };
  const h = {
    root, config, db, storage, analyzer, video, driver, clock, app: build(), local,
    restart() {
      h.services().pipeline.stop(0);
      h.app = build();
    },
    advance(ms) { time.offset += ms; },
    api: () => request(h.app),
    services: () => h.app.locals.services,

    // ---- the new flow -----------------------------------------------------------
    start: (size, user = null, contentType = 'video/mp4') => h.api().post('/api/uploads').set(as(user)).send({ contentType, size }),
    putPart: (link, bytes) => h.api().put(local(link.url)).send(bytes),
    complete: (id, user = null) => h.api().post(`/api/uploads/${id}/complete`).set(as(user)),
    async uploadInParts(spec, user = null, contentType = 'video/mp4') {
      const bytes = Buffer.isBuffer(spec) ? spec : Buffer.from(JSON.stringify(spec));
      const { body } = await h.start(bytes.length, user, contentType).expect(201);
      for (const link of body.parts) {
        const at = (link.partNumber - 1) * body.partSize;
        await h.putPart(link, bytes.subarray(at, at + body.partSize)).expect(200);
      }
      await h.complete(body.clipId, user).expect(200);
      return body.clipId;
    },
    score: (id, user = null, extra = {}) => h.api().post(`/api/clips/${id}/score`).set(as(user)).send({ confirmed: true, ...extra }),
    view: async (id, user = null) => (await h.api().get(`/api/clips/${id}`).set(as(user)).expect(200)).body,
    async feed(spec, user = null, extra = {}) {
      const id = await h.uploadInParts(spec, user);
      await h.score(id, user, extra).expect(202);
      await h.services().pipeline.idle();
      return h.view(id, user);
    },

    // ---- shortcuts --------------------------------------------------------------
    // These keep the names and results they had on the old website's flow.

    // A finished upload that has not been submitted. It belongs to the temporary
    // account the upload made, as any signed-out upload does.
    async upload(spec) {
      const bytes = Buffer.isBuffer(spec) ? spec : Buffer.from(JSON.stringify(spec));
      const created = await h.api().post('/api/uploads').send({ contentType: 'video/mp4', size: bytes.length }).expect(201);
      for (const link of created.body.parts) {
        const at = (link.partNumber - 1) * created.body.partSize;
        await h.putPart(link, bytes.subarray(at, at + created.body.partSize)).expect(200);
      }
      const cookie = created.get('Set-Cookie')?.map((c) => c.split(';')[0]).join('; ');
      await h.complete(created.body.clipId).set(cookie ? { Cookie: cookie, Origin: ORIGIN } : {}).expect(200);
      return created.body.clipId;
    },
    // Sends an uploaded clip to be scored, with /score. First the row is given
    // what clips from the old website carry: a title, a category and a payout
    // wallet, or for `wallet` null the demo mark, which nothing sets any more.
    // It is scored signed out, so no per-browser limit gets in a test's way.
    process: (id, wallet, extra: { title?: string; category?: string; location?: string } = {}) => later(async () => {
      const { title = 'Lightning', category = 'Weather', location = null } = extra;
      await db.query(
        `UPDATE clips SET title = $2, title_source = 'owner', category = $3, location = $4, wallet_address = $5, demo = $6,
           user_id = CASE WHEN user_id IN (SELECT id FROM users WHERE is_temporary) THEN NULL ELSE user_id END
         WHERE id::text = $1 AND status = 'awaiting_upload'`,
        [id, title, category, location, wallet ? wallet.publicKey.toBase58() : null, !wallet],
      );
      const { rows: [row] } = await db.query('SELECT user_id FROM clips WHERE id::text = $1', [id]);
      return h.score(id, row?.user_id ?? null);
    }),
    getClip: async (id) => (await h.api().get(`/api/clips/${id}`).expect(200)).body,
    async submit(spec, wallet, extra = {}) {
      const id = await h.upload(spec);
      await h.process(id, wallet, extra).expect(202);
      await h.services().pipeline.idle();
      return h.getClip(id);
    },

    // ---- claiming ---------------------------------------------------------------
    sign: (message, wallet) => bs58.encode(nacl.sign.detached(Buffer.from(message, 'utf8'), wallet.secretKey)),
    // The account that signs in with `wallet`: its id and session cookie.
    account(wallet): Promise<{ userId: string; cookie: string }> {
      const address = wallet.publicKey.toBase58();
      if (!accounts.has(address)) {
        accounts.set(address, (async () => {
          const post = (url) => h.api().post(url).set('Origin', ORIGIN);
          const { body: input } = await post('/api/auth/siws/nonce').send({ purpose: 'sign-in' }).expect(200);
          const message = formatSiwsMessage({ ...input, address });
          const res = await post('/api/auth/sign-in/siws').send({ address, message, signature: h.sign(message, wallet) }).expect(200);
          return { userId: res.body.userId, cookie: res.get('Set-Cookie').map((c) => c.split(';')[0]).join('; ') };
        })());
      }
      return accounts.get(address);
    },
    // The headers of that account, once `clipId` is on it if this wallet sent the
    // clip in. A wallet's first sign-in moves such clips; later ones are moved
    // here.
    async claimant(clipId, wallet) {
      const { userId, cookie } = await h.account(wallet);
      await db.query(
        `UPDATE clips SET user_id = $1 WHERE id::text = $2 AND wallet_address = $3 AND deleted_at IS NULL
           AND (user_id IS NULL OR user_id IN (SELECT id FROM users WHERE is_temporary))`,
        [userId, clipId, wallet.publicKey.toBase58()],
      );
      return { Cookie: cookie, Origin: ORIGIN, 'X-Test-User': userId };
    },
    // Claims the clip's bounty to `wallet`, as the wallet's account.
    async claim(clipId, wallet) {
      const headers = await h.claimant(clipId, wallet);
      return h.api().post(`/api/clips/${clipId}/claim`).set(headers).send({ walletAddress: wallet.publicKey.toBase58() });
    },
    // The claim where a wallet signs a message: a one-time link, as used on a
    // phone. `nonce` is the link's code. Only the newest link for a clip works.
    challenge: (clipId, wallet) => later(async () => {
      const made = await h.api().post('/api/handoffs').set(await h.claimant(clipId, wallet)).send({ clipId });
      if (made.status !== 201) return made;
      const shown = await h.api().get(`/api/handoffs/${made.body.code}`);
      shown.body.nonce = made.body.code;
      return shown;
    }),
    sendClaim: (_clipId, wallet, { nonce, message }, signer = wallet) => h.api().post(`/api/handoffs/${nonce}/claim`)
      .send({ walletAddress: wallet.publicKey.toBase58(), message, signature: h.sign(message, signer) }),
    async close() {
      await h.services().pipeline.idle();
      await h.services().pipeline.stop();
      await db.close();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
  return h;
}

const newWallet = () => Keypair.generate();
let counter = 0;
const unique = (spec = {}) => ({ n: counter++, ...spec });

export { createHarness, newWallet, unique, readSpec, stubLogger };
