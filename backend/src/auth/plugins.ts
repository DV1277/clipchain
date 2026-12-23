// Our two Better Auth plugins: wallet sign-in, and the rules Better Auth does
// not have.
import { createHmac } from 'crypto';
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { z } from 'zod';
import { ApiError } from '../lib/errors.ts';
import { attachWallet, isPlaceholderEmail, signInWallet } from './accounts.ts';
import { takeHit } from './limits.ts';

const STATUSES = { 400: 'BAD_REQUEST', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 410: 'GONE', 429: 'TOO_MANY_REQUESTS' } as const;
const fail = (status: keyof typeof STATUSES, code: string, message: string) => new APIError(STATUSES[status], { code, message });

// Our errors, in Better Auth's shape.
async function translated<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof ApiError && err.status in STATUSES) throw fail(err.status as keyof typeof STATUSES, err.code, err.message);
    throw err;
  }
}

// Endpoints under /sign-in/ are what the anonymous plugin watches, so a
// temporary account's clips move and the account is removed after this too.
function siwsPlugin({ db, siws, clock }) {
  return {
    id: 'siws',
    endpoints: {
      siwsNonce: createAuthEndpoint('/siws/nonce', {
        method: 'POST',
        body: z.object({ purpose: z.enum(['sign-in', 'add-wallet']).optional() }),
      }, async (ctx) => {
        const purpose = ctx.body.purpose ?? 'sign-in';
        let userId = null;
        if (purpose === 'add-wallet') {
          const session = await getSessionFromCtx(ctx);
          if (!session || (session.user as any).isAnonymous) throw fail(403, 'sign_in_required', 'Sign in to add a wallet.');
          userId = session.user.id;
        }
        return ctx.json(await siws.issue(purpose, userId));
      }),
      signInSiws: createAuthEndpoint('/sign-in/siws', {
        method: 'POST',
        body: z.object({ address: z.string(), message: z.string(), signature: z.string() }),
      }, async (ctx) => translated(async () => {
        const current = await getSessionFromCtx(ctx, { disableRefresh: true });
        // Already signed in for real: the wallet joins that account, which
        // takes a signature that says so, made for that account. A signature
        // made to sign in (on a look-alike site, say) cannot move a wallet or
        // merge its account into someone else's.
        if (current && !(current.user as any).isAnonymous) {
          const added = await siws.verify(ctx.body, 'add-wallet', current.user.id);
          return ctx.json(await attachWallet(db, current.user.id, added, clock()));
        }
        const address = await siws.verify(ctx.body, 'sign-in', null);
        const { userId, isNewUser } = await signInWallet(db, address, clock());
        const user = await ctx.context.internalAdapter.findUserById(userId);
        const session = await ctx.context.internalAdapter.createSession(userId);
        await setSessionCookie(ctx, { session, user });
        return ctx.json({ status: 'signed_in', userId, isNewUser });
      })),
    },
  };
}

// Better Auth limits email codes by network address. These are by email
// address, and keep its other email features switched off.
function guardPlugin({ db, secret, clock, codesPerHour = 5 }) {
  const on = (...paths: string[]) => (ctx) => paths.includes(ctx.path);
  return {
    id: 'clipchain-guards',
    hooks: {
      before: [
        {
          matcher: on('/email-otp/send-verification-otp', '/sign-in/email-otp'),
          handler: createAuthMiddleware(async (ctx) => {
            const input = (ctx.body ?? {}) as { email?: unknown; type?: unknown };
            const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
            if (isPlaceholderEmail(email)) throw fail(400, 'INVALID_EMAIL', 'That email address cannot be used.');
            if (ctx.path !== '/email-otp/send-verification-otp') return;
            if (input.type !== 'sign-in') throw fail(400, 'INVALID_OTP_TYPE', 'Codes are only sent for signing in.');
            const key = `email-code:${createHmac('sha256', secret).update(email).digest('hex')}`;
            if (!await takeHit(db, { key, max: codesPerHour, now: clock() })) {
              throw fail(429, 'too_many_codes', 'Too many codes were sent to this address. Please try again in an hour.');
            }
          }),
        },
        {
          // A temporary account is deleted when its owner signs in, so nothing
          // may be attached to it.
          matcher: on('/link-social', '/passkey/generate-register-options', '/passkey/verify-registration'),
          handler: createAuthMiddleware(async (ctx) => {
            const session = await getSessionFromCtx(ctx, { disableRefresh: true });
            if ((session?.user as any)?.isAnonymous) throw fail(403, 'sign_in_required', 'Sign in first.');
          }),
        },
      ],
    },
  };
}

export { siwsPlugin, guardPlugin };
