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
// Switches are exactly true or false, so a typo cannot open something.
const bool = (name) => {
  const raw = process.env[name];
  if (raw === undefined || raw === '' || raw === 'false') return false;
  if (raw === 'true') return true;
  throw new Error(`${name} must be true or false, got "${raw}"`);
};

// VAPID keys sign what is sent to the browsers' push services. Make a pair once
// with `npx web-push generate-vapid-keys`; changing it drops every subscription.
function pushKeys() {
  const publicKey = str('VAPID_PUBLIC_KEY');
  const privateKey = str('VAPID_PRIVATE_KEY');
  const subject = str('VAPID_SUBJECT');
  if (!publicKey && !privateKey && !subject) return null;
  const is = (value, length) => /^[A-Za-z0-9_-]+$/.test(value ?? '') && Buffer.from(value, 'base64url').length === length;
  if (!is(publicKey, 65) || !is(privateKey, 32) || !/^(mailto:|https:\/\/)\S+$/.test(subject ?? '')) {
    throw new Error('Set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (mailto: or https:) together, or none of them.');
  }
  return { publicKey, privateKey, subject };
}

const config = {
  env: str('NODE_ENV', 'development'),
  port: int('PORT', 3001),
  frontendUrl: str('FRONTEND_URL', 'http://localhost:3000'),
  publicApiUrl: str('PUBLIC_API_URL', `http://localhost:${int('PORT', 3001)}`),
  // Shared with the website, which sends it with the visitor's address
  // (lib/ip.ts). Without it everyone behind the website counts as one visitor.
  proxySecret: str('PROXY_SECRET'),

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

  // Uploads in pieces. S3 and R2 need at least 5 MiB for every piece but the last.
  uploads: {
    partBytes: 8 * 1024 * 1024,
    linkSeconds: 60 * 60,
  },

  // fake: made-up readings chosen by the file's hash, so the whole flow runs
  // locally with no AI keys and no cost. Refused in production.
  analyzer: {
    kind: str('ANALYZER', 'live'), // live | fake
    fakeDelayMs: int('FAKE_ANALYZER_DELAY_MS', 1500),
  },

  // Accounts. Google and Apple are offered only when both of their values are
  // set. The secret signs session cookies and is required in production.
  auth: {
    secret: str('BETTER_AUTH_SECRET'),
    google: { clientId: str('GOOGLE_CLIENT_ID'), clientSecret: str('GOOGLE_CLIENT_SECRET') },
    apple: { clientId: str('APPLE_CLIENT_ID'), clientSecret: str('APPLE_CLIENT_SECRET') },
  },

  // Sharing and Watch. Both switches are off until the legal work is done.
  // Shared copies go to a second bucket with its own public address; without
  // S3_PUBLIC_BUCKET they are on local disk and the API serves them at /media.
  watch: {
    sharingOpen: bool('SHARING_OPEN'),
    watchOpen: bool('WATCH_OPEN'),
    publicBucket: str('S3_PUBLIC_BUCKET'),
    publicMediaUrl: str('PUBLIC_MEDIA_URL'),
    localPublicDir: path.join(import.meta.dirname, '../data/public'),
    sharesPerDay: 5,
  },
  // Notifications (web push). Off unless all three VAPID values are set.
  push: pushKeys(),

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
    clipsBeforeSignIn: int('CLIPS_BEFORE_SIGN_IN', 1),
    clipsPerIpBeforeSignIn: int('CLIPS_PER_IP_BEFORE_SIGN_IN', 2),
    clipsPerDayTotal: int('CLIPS_PER_DAY_TOTAL', 150), // caps AI spend
    retentionDays: int('CLIP_RETENTION_DAYS', 30),
  },
};

if (!['inline', 'separate'].includes(config.scoringWorker)) {
  throw new Error(`SCORING_WORKER must be inline or separate, got "${config.scoringWorker}"`);
}

if (!['live', 'fake'].includes(config.analyzer.kind)) {
  throw new Error(`ANALYZER must be live or fake, got "${config.analyzer.kind}"`);
}
if (config.analyzer.kind === 'fake' && config.env === 'production') {
  throw new Error('ANALYZER=fake makes up scores, so it is refused when NODE_ENV=production.');
}

if (config.proxySecret && config.proxySecret.length < 32) {
  throw new Error('PROXY_SECRET must be at least 32 characters (openssl rand -base64 32).');
}
if (config.watch.publicBucket) {
  // A public address on the originals' bucket would publish every upload.
  if (config.watch.publicBucket === config.s3.bucket) throw new Error('S3_PUBLIC_BUCKET must be a different bucket from S3_BUCKET.');
  if (!config.watch.publicMediaUrl) throw new Error('PUBLIC_MEDIA_URL is required with S3_PUBLIC_BUCKET.');
} else if (config.env === 'production' && config.s3.bucket && (config.watch.sharingOpen || config.watch.watchOpen)) {
  throw new Error('SHARING_OPEN and WATCH_OPEN need S3_PUBLIC_BUCKET and PUBLIC_MEDIA_URL.');
}

if (!['devnet', 'localnet'].includes(config.solana.cluster)) {
  throw new Error('Clipchain only pays on devnet or localnet. Mainnet is not supported.');
}

export default config;
