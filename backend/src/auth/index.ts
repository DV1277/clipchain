// Better Auth inside the API: Google, Apple, email codes, passkeys, temporary
// accounts and Solana wallets, over our own database.
import { createHash, randomBytes } from 'crypto';
import { betterAuth } from 'better-auth';
import { toNodeHandler } from 'better-auth/node';
import { anonymous, emailOTP } from 'better-auth/plugins';
import { passkey } from '@better-auth/passkey';
import { createDialect } from './dialect.ts';
import { chooseSender } from './email.ts';
import type { EmailSender } from './email.ts';
import { isPlaceholderEmail, moveTemporary } from './accounts.ts';
import { guardPlugin, siwsPlugin } from './plugins.ts';
import { redact } from './redact.ts';
import { createSiws } from './siws.ts';

const DAY_SECONDS = 24 * 60 * 60;
// Carries a stand-in for the client's network address to Better Auth.
const CLIENT_HEADER = 'x-clipchain-client';

// Better Auth endpoints we do not offer. Sign-in methods are removed through
// /api/me, which never removes the last one, and temporary accounts are only
// made by the server. Provider tokens never leave it.
const DISABLED_PATHS = [
  '/sign-in/anonymous', '/delete-anonymous-user', '/unlink-account', '/passkey/delete-passkey',
  '/update-user', '/update-session', '/delete-user', '/change-email', '/change-password', '/set-password',
  '/request-password-reset', '/reset-password', '/send-verification-email', '/verify-email',
  '/email-otp/check-verification-otp', '/email-otp/verify-email', '/email-otp/request-password-reset',
  '/email-otp/reset-password', '/forget-password/email-otp', '/email-otp/request-email-change',
  '/email-otp/change-email', '/get-access-token', '/refresh-token', '/account-info',
];

const snake = (...names: string[]) => Object.fromEntries(
  names.map((name) => [name, name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)]),
);
const TIMES = snake('createdAt', 'updatedAt');

function chooseSecret(config, logger) {
  if (config.auth?.secret) return config.auth.secret;
  if (config.env === 'production') throw new Error('BETTER_AUTH_SECRET is required in production.');
  if (config.env !== 'test') {
    logger.warn?.('[auth] BETTER_AUTH_SECRET is not set: using a temporary one, so everyone is signed out when the server restarts.');
  }
  return randomBytes(32).toString('base64');
}

// The options alone, so a test can compare the tables they expect with ours.
function authOptions({ config, db, clock, logger, rateLimits = true, emailSender }: {
  config: any; db: any; clock: () => Date; logger: any; rateLimits?: boolean; emailSender?: EmailSender | null;
}) {
  const site = new URL(config.frontendUrl);
  const production = config.env === 'production';
  const secret = chooseSecret(config, logger);
  const sender = chooseSender(config.env, emailSender);
  const { google, apple } = config.auth ?? {};
  const social = {
    ...(google?.clientId && google?.clientSecret && { google: { prompt: 'select_account' as const, ...google } }),
    ...(apple?.clientId && apple?.clientSecret && { apple }),
  };
  const siws = createSiws({ db, config, clock });

  const options = {
    appName: 'Clipchain',
    // The website's address, not the API's: the browser reaches /api through
    // the website, so cookies are first-party and OAuth returns there.
    baseURL: site.origin,
    basePath: '/api/auth',
    secret,
    database: { dialect: createDialect(db), type: 'postgres' as const, transaction: true },
    trustedOrigins: [site.origin, ...('apple' in social ? ['https://appleid.apple.com'] : [])],
    telemetry: { enabled: false },
    // No `level`: setting one also makes Better Auth print request errors to the
    // console itself, past this function.
    logger: {
      log: (level: string, message: string, ...args: any[]) => {
        const detail = args.map((a) => a?.message ?? (typeof a === 'string' ? a : '')).join(' ');
        logger.error(redact(`[auth] ${level}: ${message} ${detail}`.trim()));
      },
    },
    socialProviders: social,
    user: {
      modelName: 'users',
      fields: { ...TIMES, ...snake('emailVerified') },
      additionalFields: {
        handle: { type: 'string' as const, required: false, input: false },
        role: { type: 'string' as const, required: false, defaultValue: 'user', input: false },
      },
    },
    session: {
      modelName: 'sessions',
      fields: { ...TIMES, ...snake('expiresAt', 'ipAddress', 'userAgent', 'userId') },
      expiresIn: 30 * DAY_SECONDS,
      updateAge: DAY_SECONDS,
    },
    account: {
      modelName: 'accounts',
      fields: {
        ...TIMES,
        ...snake('accountId', 'providerId', 'userId', 'accessToken', 'refreshToken', 'idToken',
          'accessTokenExpiresAt', 'refreshTokenExpiresAt'),
      },
      encryptOAuthTokens: true,
      // Accounts join by email only when the provider has confirmed it. A
      // signed-in person may add a provider with another email.
      accountLinking: { enabled: true, trustedProviders: [], allowDifferentEmails: true },
    },
    verification: { modelName: 'verifications', fields: { ...TIMES, ...snake('expiresAt') } },
    databaseHooks: {
      // No account is made from an email its provider has not confirmed.
      // Otherwise someone could make an account under another person's address,
      // add their own wallet, and wait for the owner to sign in. (Wallet
      // accounts are made in accounts.ts; temporary ones end in .invalid.)
      user: { create: { before: async (user) => (user.emailVerified || isPlaceholderEmail(user.email) ? undefined : false) } },
      // Network addresses and browser details are not worth keeping.
      session: { create: { before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }) } },
    },
    rateLimit: {
      enabled: rateLimits,
      storage: 'database' as const,
      modelName: 'rate_limits',
      fields: snake('lastRequest'),
      customRules: {
        '/get-session': false as const,
        '/siws/nonce': { window: 60, max: 30 },
        '/sign-in/siws': { window: 60, max: 20 },
      },
    },
    advanced: {
      cookiePrefix: 'clipchain',
      useSecureCookies: production || site.protocol === 'https:',
      // Set explicitly: Better Auth turns these off by itself under NODE_ENV=test.
      disableCSRFCheck: false,
      disableOriginCheck: false,
      ipAddress: { ipAddressHeaders: [CLIENT_HEADER] },
    },
    disabledPaths: DISABLED_PATHS,
    plugins: [
      anonymous({
        emailDomainName: 'temporary.invalid',
        schema: { user: { fields: { isAnonymous: 'is_temporary' } } },
        onLinkAccount: async ({ anonymousUser, newUser }) => {
          await moveTemporary(db, anonymousUser.user.id, newUser.user.id);
        },
      }),
      ...(sender ? [emailOTP({
        otpLength: 6,
        expiresIn: 5 * 60,
        allowedAttempts: 5,
        storeOTP: 'hashed',
        async sendVerificationOTP({ email, otp }) {
          await sender.sendCode(email, otp);
        },
      })] : []),
      passkey({
        rpID: site.hostname,
        rpName: 'Clipchain',
        origin: site.origin,
        schema: {
          passkey: {
            modelName: 'passkeys',
            fields: { ...snake('publicKey', 'userId', 'deviceType', 'backedUp', 'createdAt'), credentialID: 'credential_id' },
          },
        },
      }),
      siwsPlugin({ db, siws, clock }),
      guardPlugin({ db, secret, clock }),
    ],
  };
  const enabled = { wallet: true, google: 'google' in social, apple: 'apple' in social, email: Boolean(sender), passkey: true };
  return { options, siws, enabled };
}

function createAuth(input: Parameters<typeof authOptions>[0]) {
  const { options, siws, enabled } = authOptions(input);
  const instance = betterAuth(options);
  const handler = toNodeHandler(instance);

  // Better Auth keys its rate limits by client address and stores the key, so
  // it is given an address-shaped hash in place of the real one.
  async function clientKey(req, hashIp: (ip: string) => Promise<string>) {
    const hash = createHash('sha256').update(await hashIp(req.ip)).digest('hex');
    return `fd${hash.slice(0, 2)}:${hash.slice(2, 6)}:${hash.slice(6, 10)}:${hash.slice(10, 14)}::1`;
  }

  return { instance, siws, enabled, clientKey, handler };
}

export { createAuth, authOptions, CLIENT_HEADER, DISABLED_PATHS };
