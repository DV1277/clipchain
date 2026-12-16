const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { rateLimit } = require('express-rate-limit');
const { ApiError } = require('./lib/errors');
const { TRUSTED_PROXIES, createIpHasher } = require('./lib/ip');
const { createPipeline } = require('./clips/pipeline');
const { createRetention } = require('./clips/retention');
const { createClaims } = require('./payout/claims');

// Short-term limits against scripts. Counts live in memory, which is enough for
// one server; the daily limits that protect money are counted in the database.
function createLimiter(enabled) {
  return (name, { perHour }) => (enabled
    ? rateLimit({
      windowMs: 60 * 60 * 1000,
      limit: perHour,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      identifier: name,
      handler: (req, res, next) => next(new ApiError(429, 'rate_limited', 'Too many requests. Please wait a while and try again.')),
    })
    : (req, res, next) => next());
}

// Required: config, db (migrated), storage, payoutDriver, analyzer.
// Optional, mostly for tests: clock, logger, rateLimits, claimOptions.
function createApp({
  config, db, storage, payoutDriver, analyzer,
  clock = () => new Date(), logger = console, rateLimits = true, claimOptions = {},
}) {
  const shared = { config, db, storage, analyzer, driver: payoutDriver, clock, logger };
  const services = {
    pipeline: createPipeline(shared),
    claims: createClaims({ ...shared, ...claimOptions }),
    runRetention: createRetention(shared),
  };
  const context = { ...shared, ...services, limiter: createLimiter(rateLimits), hashIp: createIpHasher(db) };

  const app = express();
  app.locals.services = services;
  app.set('trust proxy', TRUSTED_PROXIES);
  app.use(helmet());
  app.use(cors({
    origin: config.frontendUrl.replace(/\/+$/, ''),
    methods: ['GET', 'POST', 'PUT'],
    allowedHeaders: ['Content-Type'],
  }));
  app.use(express.json({ limit: '16kb' }));

  for (const name of ['meta', 'uploads', 'clips', 'claims', 'feedback']) {
    app.use('/api', require(`./routes/${name}`)(context));
  }

  app.use((req, res, next) => next(new ApiError(404, 'not_found', 'There is nothing at this address.')));

  // Express recognises an error handler by its four arguments.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const known = toApiError(err);
    if (!known) logger.error(`[http] ${req.method} ${req.path}:`, err.stack || err.message);
    const { status, code, message } = known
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

module.exports = { createApp };
