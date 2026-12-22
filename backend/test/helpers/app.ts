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
  solana: { cluster: 'devnet', payoutMode: 'treasury', programId: null },
  bounty: { coefficientLamports: 1_000_000, minScoreX10: 60, maxPayoutLamports: 100_000_000, dailyCapLamports: 1_000_000_000 },
  limits: {
    maxClipBytes: 1000, maxClipSeconds: 60, clipsPerWalletPerDay: 100, clipsPerIpPerDay: 100, clipsPerDayTotal: 1000, retentionDays: 30,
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

async function createHarness({ rateLimits = false, tweak = null, work = true }: { rateLimits?: boolean; tweak?: (config: any) => void; work?: boolean } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'clipchain-test-'));
  const config = testConfig(root);
  if (tweak) tweak(config);
  const db = await openDatabase();
  await migrate(db);
  const storage = createLocalStorage(config);
  const analyzer = fakeAnalyzer();
  const driver = fakeDriver();
  const time = { offset: 0 };
  const clock = () => new Date(Date.now() + time.offset);
  const build = () => createApp({
    config, db, storage, analyzer, payoutDriver: driver, clock, rateLimits, logger: { error() {} }, claimOptions: { confirmWaitMs: 60, pollMs: 5 }, pipelineOptions: { pollMs: 0, work },
  });
  const h = {
    root, config, db, storage, analyzer, driver, clock, app: build(),
    restart() {
      h.services().pipeline.stop(0);
      h.app = build();
    },
    advance(ms) { time.offset += ms; },
    api: () => request(h.app),
    services: () => h.app.locals.services,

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

export { createHarness, newWallet, unique };
