import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { ApiError, asyncRoute } from './lib/errors.ts';
import { TRUSTED_PROXIES, createIpHasher, trustWebsite } from './lib/ip.ts';
import { createPipeline } from './clips/pipeline.ts';
import { createRetention } from './clips/retention.ts';
import { createClaims } from './payout/claims.ts';
import { CLIENT_HEADER, createAuth } from './auth/index.ts';
import { createSessions, sameOrigin } from './auth/session.ts';
import { clearOldHits, takeHit } from './auth/limits.ts';
import { redact } from './auth/redact.ts';
import { createSubmitterKeys } from './auth/submitter.ts';
import metaRoutes from './routes/meta.ts';
import uploadRoutes from './routes/uploads.ts';
import clipRoutes from './routes/clips.ts';
import feedbackRoutes from './routes/feedback.ts';
import meRoutes from './routes/me.ts';
import exportRoutes from './routes/export.ts';
import walletRoutes from './routes/wallets.ts';
import chainRoutes from './routes/chain.ts';
import claimClipRoutes from './routes/claim.ts';
import handoffRoutes from './routes/handoffs.ts';
import watchRoutes from './routes/watch.ts';
import reportRoutes from './routes/reports.ts';
import adminRoutes from './routes/admin.ts';
import mediaRoutes from './routes/media.ts';
import { createWatchFiles } from './watch/files.ts';
import { createPreservation } from './watch/preserve.ts';
import { createShares } from './watch/shares.ts';
import { createFeed } from './watch/feed.ts';
import { createReports } from './watch/reports.ts';
import { createAdmin } from './watch/admin.ts';
import pushRoutes from './routes/push.ts';
import { createNotifier } from './notify/send.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// New temporary accounts per network address per hour.
const TEMPORARY_PER_HOUR = 30;

const HOUR_MS = 60 * 60 * 1000;

// Where express-rate-limit keeps one limit's counts: a row per caller in the
// database, so every server counts together and a restart forgets nothing.
function databaseStore({ db, clock, name }) {
  return {
    localKeys: false,
    prefix: `${name}:`, // tells the limits apart for the library's own checks
    async increment(key) {
      const now = clock();
      const { rows: [row] } = await db.query(
        `INSERT INTO request_limits AS r (name, client_hash, hits, resets_at) VALUES ($1, $2, 1, $3)
         ON CONFLICT (name, client_hash) DO UPDATE SET
           hits = CASE WHEN r.resets_at <= $4 THEN 1 ELSE LEAST(r.hits, 1000000) + 1 END,
           resets_at = CASE WHEN r.resets_at <= $4 THEN excluded.resets_at ELSE r.resets_at END
         RETURNING hits, resets_at`,
        [name, key, new Date(now.getTime() + HOUR_MS), now],
      );
      return { totalHits: row.hits, resetTime: new Date(row.resets_at) };
    },
    async decrement(key) {
      await db.query('UPDATE request_limits SET hits = GREATEST(hits - 1, 0) WHERE name = $1 AND client_hash = $2', [name, key]);
    },
    async resetKey(key) {
      await db.query('DELETE FROM request_limits WHERE name = $1 AND client_hash = $2', [name, key]);
    },
  };
}

// Short-term limits against scripts, per hour and per hashed IP address. The
// daily limits that protect money are counted separately, from the clips.
function createLimiter({ enabled, db, clock, hashIp }) {
  return (name, { perHour }) => (enabled
    ? rateLimit({
      windowMs: HOUR_MS,
      limit: perHour,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      identifier: name,
      store: databaseStore({ db, clock, name }),
      keyGenerator: (req) => hashIp(req.ip),
      // hashIp groups IPv6 by subnet, which this check cannot see.
      validate: { keyGeneratorIpFallback: false },
      handler: (req, res, next) => next(new ApiError(429, 'rate_limited', 'Too many requests. Please wait a while and try again.')),
    })
    : (req, res, next) => next());
}

// Required: config, db (migrated), storage, payoutDriver, analyzer.
// Optional, mostly for tests: clock, logger, rateLimits, claimOptions,
// pipelineOptions ({ work: false } leaves scoring to a separate worker),
// testUserHeader (tests only: the X-Test-User header says who is asking),
// watchOptions ({ publicStore, purge }: see watch/files.ts),
// emailSender (see auth/email.ts; null switches email sign-in off).
// pushSend stands in for web-push's sendNotification in tests.
function createApp({
  config, db, storage, payoutDriver, analyzer,
  clock = () => new Date(), logger = console, rateLimits = true, claimOptions = {}, pipelineOptions = {},
  testUserHeader = false, emailSender = undefined, watchOptions = {}, pushSend = undefined,
}) {
  // Checked first, so nothing else can fail before this does.
  if (testUserHeader && config.env !== 'test') throw new Error('testUserHeader is for tests only.');
  const shared ={ config, db, storage, analyzer, driver: payoutDriver, clock, logger };
  const files = createWatchFiles({ db, storage, config, logger, clock, ...watchOptions });
  // In tests (pollMs 0) it sends only when drain() is called.
  const notifier = createNotifier({ ...shared, send: pushSend, pollMs: (pipelineOptions as { pollMs?: number }).pollMs === 0 ? 0 : undefined });
  const services = {
    notifier,
    pipeline: createPipeline({ ...shared, watchFiles: files, notifier, ...pipelineOptions }),
    claims: createClaims({ ...shared, ...claimOptions }),
    runRetention: createRetention(shared),
  };
  const hashIp = createIpHasher(db);
  const auth = createAuth({ config, db, clock, logger, rateLimits, emailSender });
  const sessions = createSessions({
    auth,
    hashIp,
    limitTemporary: async (req) => {
      if (!rateLimits) return;
      const now = clock();
      await clearOldHits(db, now);
      if (!await takeHit(db, { key: `temporary:${await hashIp(req.ip)}`, max: TEMPORARY_PER_HOUR, now })) {
        throw new ApiError(429, 'rate_limited', 'Too many requests. Please wait a while and try again.');
      }
    },
  });
  const shares = createShares({ ...shared, files, pipeline: services.pipeline });
  const preservation = createPreservation(shared);
  const watch = {
    files,
    shares,
    feed: createFeed({ db, files, clock }),
    reports: createReports({ db, shares, files, preservation, clock, logger }),
    admin: createAdmin({ ...shared, files, shares, preservation, pipeline: services.pipeline }),
  };
  const context = {
    ...shared, ...services, ...watch, auth, sessions, hashIp, submitters: createSubmitterKeys(db),
    limiter: createLimiter({ enabled: rateLimits, db, clock, hashIp }),
  };

  const app = express();
  app.locals.services = services;
  app.set('trust proxy', TRUSTED_PROXIES);
  // First, so every limit and hash below sees the visitor and not the website.
  app.use(trustWebsite(config.proxySecret));
  if (config.env === 'production' && !config.proxySecret) {
    logger.warn?.('[server] PROXY_SECRET is not set: everyone who comes through the website shares one set of hourly and daily limits.');
  }
  app.use(helmet());
  // Public files, outside /api: no session is read for them.
  app.use('/media', mediaRoutes(context));
  app.use(cors({
    origin: config.frontendUrl.replace(/\/+$/, ''),
    methods: ['GET', 'POST', 'PUT'],
    allowedHeaders: ['Content-Type'],
  }));
  // Better Auth reads JSON itself, so it comes before the JSON parser. The body
  // is collected here only to cap its size.
  const ownOrigin = sameOrigin(config.frontendUrl);
  // Apple and Google return to /callback/ from their own pages; the OAuth state
  // protects those. Every other write has to come from our website.
  app.use('/api/auth', (req, res, next) => (req.path.startsWith('/callback/') ? next() : ownOrigin(req, res, next)));
  app.all('/api/auth/*', express.text({ type: () => true, limit: '64kb' }), asyncRoute(async (req, res) => {
    if (typeof req.body !== 'string') req.body = undefined;
    // Set here, over anything the client sent, so it cannot be chosen.
    req.headers[CLIENT_HEADER] = await auth.clientKey(req, hashIp);
    await auth.handler(req, res);
  }));
  app.use('/api', ownOrigin, sessions.load);
  app.use(express.json({ limit: '16kb' }));
  app.post('/api/uploads', sessions.ensureUser);
  // A deleted clip is gone for every route, whichever file it is in.
  app.use('/api/clips/:id', asyncRoute(async (req, res, next) => {
    if (UUID.test(req.params.id)) {
      const { rows } = await db.query('SELECT 1 FROM clips WHERE id = $1 AND deleted_at IS NOT NULL', [req.params.id]);
      if (rows.length) throw new ApiError(404, 'not_found', 'There is no clip with that id.');
    }
    next();
  }));

  // Sign-in sets req.userId. This stands in for it in tests, where anyone could
  // claim to be anyone, so it cannot be turned on anywhere else.
  if (testUserHeader) {
    if (config.env !== 'test') throw new Error('testUserHeader is for tests only.');
    app.use('/api', (req: express.Request & { userId?: string | null }, res, next) => {
      req.userId = req.get('x-test-user') || null;
      next();
    });
  }

  // Watch comes first: taking a share down has to run before a delete.
  const routers = [
    watchRoutes, reportRoutes, adminRoutes,
    metaRoutes, uploadRoutes, clipRoutes, feedbackRoutes, meRoutes,
    exportRoutes, walletRoutes, chainRoutes, claimClipRoutes, handoffRoutes,
    pushRoutes,
  ];
  for (const routes of routers) {
    app.use('/api', routes(context));
  }

  app.use((req, res, next) => next(new ApiError(404, 'not_found', 'There is nothing at this address.')));

  // Express recognises an error handler by its four arguments.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const known = toApiError(err);
    // A handoff code in a path is a secret, and a path can name a wallet. Express
    // routes without regard to case, so the code is found the same way.
    const path = redact(req.path.replace(/\/handoffs\/[^/]+/i, '/handoffs/[code]'));
    if (!known) logger.error(`[http] ${req.method} ${path}:`, redact(err.stack || err.message));
    const { status, code, message }: { status: number; code: string; message: string } = known
      || { status: 500, code: 'internal_error', message: 'Something went wrong on our side. Please try again.' };
    return res.status(status).json({ error: { code, message } });
  });
  return app;
}

// Express's own errors (bad JSON, bad URL encoding, body too big) carry a 4xx
// status. Their messages can quote the input, so they are replaced.
function toApiError(err) {
  if (err instanceof ApiError) return err;
  if (err.status === 413) return new ApiError(413, 'body_too_large', 'The request is too large.');
  if (err.code === 'too_large') return new ApiError(413, 'clip_too_large', 'This file is larger than the upload limit.');
  if (err.status >= 400 && err.status < 500) return new ApiError(400, 'invalid_request', 'The request could not be read.');
  return null;
}

export { createApp };
