import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.join(import.meta.dirname, '../.env'), quiet: true });

const int = (name, fallback) => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number, got "${raw}"`);
  return value;
};
const str = (name, fallback = null) => process.env[name] || fallback;

const config = {
  env: str('NODE_ENV', 'development'),
  port: int('PORT', 3001),
  frontendUrl: str('FRONTEND_URL', 'http://localhost:3000'),
  publicApiUrl: str('PUBLIC_API_URL', `http://localhost:${int('PORT', 3001)}`),

  // Postgres in production. Without DATABASE_URL an embedded PGlite database is
  // stored in backend/data so the app runs with no setup.
  databaseUrl: str('DATABASE_URL'),
  pgliteDir: str('PGLITE_DIR', path.join(import.meta.dirname, '../data/pglite')),

  // Any S3-compatible bucket (Cloudflare R2 in production). Without S3_BUCKET
  // files are stored on local disk in backend/data/objects.
  s3: {
    endpoint: str('S3_ENDPOINT'),
    region: str('S3_REGION', 'auto'),
    bucket: str('S3_BUCKET'),
    accessKeyId: str('S3_ACCESS_KEY_ID'),
    secretAccessKey: str('S3_SECRET_ACCESS_KEY'),
  },
  localObjectsDir: path.join(import.meta.dirname, '../data/objects'),
  tmpDir: path.join(import.meta.dirname, '../tmp'),

  geminiApiKey: str('GEMINI_API_KEY'),
  // Measured 16 Dec 2026: gemini-3.8-flash returned 503 or timed out on most video
  // requests, while the flash-lite models answered in about 5 seconds.
  geminiModel: str('GEMINI_MODEL', 'gemini-3.5-flash-lite'),
  geminiFallbackModel: str('GEMINI_FALLBACK_MODEL', 'gemini-3.1-flash-lite'),
  twelvelabsApiKey: str('TWELVELABS_API_KEY'),
  twelvelabsModel: str('TWELVELABS_MODEL', 'pegasus1.6'),

  solana: {
    cluster: str('SOLANA_CLUSTER', 'devnet'), // devnet | localnet. Mainnet is refused.
    rpcUrl: str('SOLANA_RPC_URL', 'https://api.devnet.solana.com'),
    payoutMode: str('PAYOUT_MODE', 'treasury'), // treasury | program
    treasurySecret: str('TREASURY_SECRET_KEY'), // JSON array or base58
    oracleSecret: str('ORACLE_SECRET_KEY'),
    programId: str('BOUNTY_PROGRAM_ID'),
  },

  bounty: {
    coefficientLamports: int('BOUNTY_COEFFICIENT_LAMPORTS', 1_000_000),
    minScoreX10: int('BOUNTY_MIN_SCORE_X10', 60),
    maxPayoutLamports: int('BOUNTY_MAX_PAYOUT_LAMPORTS', 100_000_000),
    dailyCapLamports: int('BOUNTY_DAILY_CAP_LAMPORTS', 1_000_000_000),
  },

  // inline: the API also scores clips. separate: run `npm run worker` as its
  // own process, so the process that opens untrusted videos never holds the
  // payout key. The embedded database allows one process, so it needs inline.
  scoringWorker: str('SCORING_WORKER', 'inline'),

  limits: {
    maxClipBytes: int('MAX_CLIP_BYTES', 100 * 1024 * 1024),
    maxClipSeconds: int('MAX_CLIP_SECONDS', 60),
    clipsPerWalletPerDay: int('CLIPS_PER_WALLET_PER_DAY', 5),
    clipsPerIpPerDay: int('CLIPS_PER_IP_PER_DAY', 10),
    clipsPerDayTotal: int('CLIPS_PER_DAY_TOTAL', 150), // caps AI spend
    retentionDays: int('CLIP_RETENTION_DAYS', 30),
  },
};

if (!['inline', 'separate'].includes(config.scoringWorker)) {
  throw new Error(`SCORING_WORKER must be inline or separate, got "${config.scoringWorker}"`);
}

if (!['devnet', 'localnet'].includes(config.solana.cluster)) {
  throw new Error('Clipchain only pays on devnet or localnet. Mainnet is not supported.');
}

export default config;
