// Addresses and settings shared by the two servers and the tests. Every secret
// here is made up and used by this suite only.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const WEB = 'http://localhost:3921'
export const API = 'http://localhost:4921'

export const ROOT = path.resolve(import.meta.dirname, '../..')

/**
 * The run's temp folder: database, stored videos, API log and generated clips.
 * The config is read first and sets it, so the workers and servers share it.
 */
export const STATE = (process.env.E2E_STATE_DIR ??= fs.mkdtempSync(path.join(os.tmpdir(), 'clipchain-e2e-')))
export const API_LOG = path.join(STATE, 'api.log')

const PROXY_SECRET = 'e2e-only-proxy-secret-never-used-anywhere-else'

// Set, even when empty, so that nothing is read from a developer's backend/.env.
const unset = Object.fromEntries(
  [
    'DATABASE_URL', 'S3_BUCKET', 'S3_ENDPOINT', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_PUBLIC_BUCKET', 'PUBLIC_MEDIA_URL',
    'GEMINI_API_KEY', 'TWELVELABS_API_KEY', 'TREASURY_SECRET_KEY', 'ORACLE_SECRET_KEY', 'BOUNTY_PROGRAM_ID',
    'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'APPLE_CLIENT_ID', 'APPLE_CLIENT_SECRET',
    'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT', 'SHARING_OPEN', 'WATCH_OPEN',
  ].map((name) => [name, '']),
)

export const apiEnv: Record<string, string> = {
  ...unset,
  NODE_ENV: 'development',
  PORT: '4921',
  FRONTEND_URL: WEB,
  PUBLIC_API_URL: API,
  PROXY_SECRET,
  BETTER_AUTH_SECRET: 'e2e-only-better-auth-secret-never-used-anywhere-else',
  ANALYZER: 'fake',
  // Long enough for the stages to be seen, and for the accessibility check of
  // the chewing screen (which waits up to 3 s for animations) to finish before
  // the verdict replaces it on a slow machine.
  FAKE_ANALYZER_DELAY_MS: '5000',
  PAYOUT_MODE: 'fake',
  SOLANA_CLUSTER: 'devnet',
  SCORING_WORKER: 'inline',
  PGLITE_DIR: path.join(STATE, 'pglite'),
  // The whole site's daily caps, on clips and on bounties paid, would stop a long
  // run. Every other limit is left as it is. Payouts here are fake.
  CLIPS_PER_DAY_TOTAL: '100000',
  BOUNTY_DAILY_CAP_LAMPORTS: '1000000000000',
  E2E_STATE_DIR: STATE,
}

export const webEnv: Record<string, string> = {
  API_ORIGIN: API,
  NEXT_PUBLIC_API_URL: '/api',
  NEXT_PUBLIC_SITE_URL: WEB,
  NEXT_PUBLIC_TEST_WALLET: '1',
  NEXT_PUBLIC_API_MOCK: '',
  NEXT_TELEMETRY_DISABLED: '1',
  // With these two, src/proxy.ts passes each visitor's address to the API as it
  // does on Vercel, so every test counts as its own visitor against the hourly
  // and daily limits. The tests set the address (support/fixtures.ts).
  PROXY_SECRET,
}
