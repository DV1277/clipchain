import fs from 'fs';
import os from 'os';
import path from 'path';
import { createHash, randomBytes } from 'crypto';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import request from 'supertest';
import { Keypair } from '@solana/web3.js';
import { openDatabase } from '../../src/db/index.ts';
import { migrate } from '../../src/db/migrate.ts';
import { createLocalStorage } from '../../src/storage/local.ts';
import { createApp } from '../../src/app.ts';

const testConfig = (root) => ({
  env: 'test',
  frontendUrl: 'http://localhost:3000',
  publicApiUrl: 'http://api.test',
  localObjectsDir: path.join(root, 'objects'),
  tmpDir: path.join(root, 'tmp'),
  uploads: { partBytes: 8 * 1024 * 1024, linkSeconds: 3600 },
  analyzer: { kind: 'live', fakeDelayMs: 0 },
  solana: { cluster: 'devnet', payoutMode: 'treasury', programId: null },
  bounty: { coefficientLamports: 1_000_000, minScoreX10: 60, maxPayoutLamports: 100_000_000, dailyCapLamports: 1_000_000_000 },
  limits: {
    maxClipBytes: 1000, maxClipSeconds: 60, clipsPerWalletPerDay: 100, clipsPerIpPerDay: 100, clipsPerDayTotal: 1000, retentionDays: 30,
    clipsBeforeSignIn: 1, clipsPerIpBeforeSignIn: 2,
  },
});

// The uploaded "video" is a small JSON file that says how it should be
// analysed, so each test controls the result through its content.
const readSpec = (filePath) => JSON.parse(fs.readFileSync(filePath, 'utf8'));
function fakeAnalyzer() {
  const analyzer = {
    calls: 0,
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

// `analyzer` and `video` replace the fakes, for tests with real video files.
type Options = { rateLimits?: boolean; tweak?: (config: any) => void; work?: boolean; testUserHeader?: boolean; appOptions?: object; analyzer?: any; video?: any };

async function createHarness({ rateLimits = false, tweak = null, work = true, testUserHeader = false, appOptions = {}, ...replace }: Options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'clipchain-test-'));
  const config = testConfig(root);
  if (tweak) tweak(config);
  const db = await openDatabase();
  await migrate(db);
  const storage = createLocalStorage(config);
  const analyzer = replace.analyzer ?? fakeAnalyzer();
  const video = 'video' in replace ? replace.video : fakeVideo();
  const driver = fakeDriver();
  const time = { offset: 0 };
  const clock = () => new Date(Date.now() + time.offset);
  const build = () => createApp({
    config, db, storage, analyzer, payoutDriver: driver, clock, rateLimits, testUserHeader, logger: { error() {} },
    claimOptions: { confirmWaitMs: 60, pollMs: 5 }, pipelineOptions: { pollMs: 0, work, ...(video && { video }) },
    ...appOptions,
  });
  const as = (user) => (user ? { 'X-Test-User': user } : {});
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

    // ---- the old flow ------------------------------------------------------------
    async upload(spec) {
      const bytes = Buffer.isBuffer(spec) ? spec : Buffer.from(JSON.stringify(spec));
      const created = await h.api().post('/api/uploads').send({ contentType: 'video/mp4', size: bytes.length }).expect(201);
      await h.api().put(new URL(created.body.upload.url).pathname).set('Content-Type', 'video/mp4').send(bytes).expect(200);
      return created.body.clipId;
    },
    process: (id, wallet, extra = {}) => h.api().post(`/api/clips/${id}/process`).send({
      title: 'Lightning', category: 'Weather', location: null, walletAddress: wallet ? wallet.publicKey.toBase58() : null, rightsConfirmed: true, ...extra,
    }),
    getClip: async (id) => (await h.api().get(`/api/clips/${id}`).expect(200)).body,
    async submit(spec, wallet, extra) {
      const id = await h.upload(spec);
      await h.process(id, wallet, extra).expect(202);
      await h.services().pipeline.idle();
      return h.getClip(id);
    },

    challenge: (clipId, wallet) => h.api().post('/api/claims/challenge').send({ clipId, walletAddress: wallet.publicKey.toBase58() }),
    sign: (message, wallet) => bs58.encode(nacl.sign.detached(Buffer.from(message, 'utf8'), wallet.secretKey)),
    sendClaim: (clipId, wallet, { nonce, message }, signer = wallet) => h.api().post('/api/claims').send({
      clipId, walletAddress: wallet.publicKey.toBase58(), nonce, signature: h.sign(message, signer),
    }),
    async claim(clipId, wallet) {
      const { body } = await h.challenge(clipId, wallet).expect(200);
      return h.sendClaim(clipId, wallet, body);
    },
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

export { createHarness, newWallet, unique, readSpec };
