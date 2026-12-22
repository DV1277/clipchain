// Who is asking. Every /api request gets req.userId (string or null) and
// req.user; that is all the other routes need to know about accounts.
import { fromNodeHeaders } from 'better-auth/node';
import { ApiError, asyncRoute } from '../lib/errors.ts';
import { CLIENT_HEADER } from './index.ts';

interface RequestUser {
  id: string;
  isTemporary: boolean;
  role: 'user' | 'admin';
  handle: string | null;
}

const asUser = (user): RequestUser => ({
  id: user.id, isTemporary: Boolean(user.isAnonymous), role: user.role ?? 'user', handle: user.handle ?? null,
});

function forwardCookies(res, headers: Headers) {
  const cookies = headers?.getSetCookie?.() ?? [];
  if (cookies.length) res.append('Set-Cookie', cookies);
}

function createSessions({ auth, hashIp, limitTemporary }) {
  async function headersOf(req) {
    const headers = fromNodeHeaders(req.headers);
    headers.set(CLIENT_HEADER, await auth.clientKey(req, hashIp));
    return headers;
  }

  const load = asyncRoute(async (req, res, next) => {
    req.userId = null;
    req.user = null;
    // Most requests carry no session, and need no database query to say so.
    if (req.headers.cookie?.includes('session_token=')) {
      const { response, headers } = await auth.instance.api.getSession({ headers: await headersOf(req), returnHeaders: true });
      forwardCookies(res, headers);
      if (response) {
        req.user = asUser(response.user);
        req.userId = req.user.id;
      }
    }
    next();
  });

  // Gives someone who has not signed in a temporary account, so their clip
  // belongs to somebody and can move to their real account later.
  const ensureUser = asyncRoute(async (req, res, next) => {
    if (!req.userId) {
      await limitTemporary(req);
      const { response, headers } = await auth.instance.api.signInAnonymous({ headers: await headersOf(req), returnHeaders: true });
      forwardCookies(res, headers);
      req.user = asUser({ ...response.user, isAnonymous: true });
      req.userId = req.user.id;
    }
    next();
  });

  return { load, ensureUser, headersOf };
}

// Cross-site request forgery: a browser says which page sent a request. Writes
// from any page but our own are refused. A request with a cookie must say.
function sameOrigin(frontendUrl: string) {
  const trusted = new URL(frontendUrl).origin;
  const originOf = (url: string) => { try { return new URL(url).origin; } catch { return 'null'; } };
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const { origin, referer, cookie } = req.headers;
    const from = origin ?? (referer && originOf(referer));
    const site = req.headers['sec-fetch-site'];
    const ok = from ? from === trusted : !cookie && (!site || site === 'same-origin' || site === 'none');
    return next(ok ? undefined : new ApiError(403, 'forbidden_origin', 'This request came from another website.'));
  };
}

const requireUser = (req, res, next) => next(req.userId ? undefined : new ApiError(401, 'not_signed_in', 'Please sign in first.'));

// Signed in for real: not a temporary account.
const requireAccount = (req, res, next) => {
  if (!req.userId) return requireUser(req, res, next);
  return next(req.user.isTemporary ? new ApiError(403, 'sign_in_required', 'Sign in to do this.') : undefined);
};

export { createSessions, sameOrigin, requireUser, requireAccount };
export type { RequestUser };
