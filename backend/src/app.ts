import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { ApiError } from './lib/errors.ts';
import { TRUSTED_PROXIES, createIpHasher } from './lib/ip.ts';
import { createPipeline } from './clips/pipeline.ts';
import { createRetention } from './clips/retention.ts';
import { createClaims } from './payout/claims.ts';
import metaRoutes from './routes/meta.ts';
import uploadRoutes from './routes/uploads.ts';
import clipRoutes from './routes/clips.ts';
import claimRoutes from './routes/claims.ts';
import feedbackRoutes from './routes/feedback.ts';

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
// Optional, mostly for tests: clock, logger, rateLimits, claimOptions,
// pipelineOptions ({ work: false } leaves scoring to a separate worker).
function createApp({
  config, db, storage, payoutDriver, analyzer,
  clock = () => new Date(), logger = console, rateLimits = true, claimOptions = {}, pipelineOptions = {},
}) {
  const shared = { config, db, storage, analyzer, driver: payoutDriver, clock, logger };
  const services = {
    pipeline: createPipeline({ ...shared, ...pipelineOptions }),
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

  for (const routes of [metaRoutes, uploadRoutes, clipRoutes, claimRoutes, feedbackRoutes]) {
    app.use('/api', routes(context));
  }

  app.use((req, res, next) => next(new ApiError(404, 'not_found', 'There is nothing at this address.')));

  // Express recognises an error handler by its four arguments.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const known = toApiError(err);
    if (!known) logger.error(`[http] ${req.method} ${req.path}:`, err.stack || err.message);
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
