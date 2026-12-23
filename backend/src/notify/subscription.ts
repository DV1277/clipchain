// What a browser sends to be notified, checked before it is stored.
//
// The server later makes a request to `endpoint`, so it must be one of the push
// services browsers really use. Anything else would let a caller point this
// server at an address of their choosing.
//
// web-push reads the address with Node's old url.parse, not with `new URL`, and
// the two can disagree about the host: `https://inside;.push.apple.com/` is one
// name to `new URL` and the host `inside` to url.parse. So the name may hold
// only the characters of a host name, and both must read the same address.
import { parse as legacyParse } from 'node:url';
import { invalid } from '../lib/validate.ts';

const PUSH_HOSTS = [
  'fcm.googleapis.com', // Chrome, Brave, Samsung Internet
  'android.googleapis.com',
  '.push.services.mozilla.com', // Firefox
  '.push.apple.com', // Safari and iPhone
  '.notify.windows.com', // Edge
];

const HOSTNAME = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;

// Checked when a subscription is stored and again before every send, so a row
// stored under an older rule cannot be used.
function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2000) return false;
  let url: URL;
  let sent: ReturnType<typeof legacyParse>;
  try {
    url = new URL(value);
    sent = legacyParse(value);
  } catch {
    return false;
  }
  const host = url.hostname;
  return url.protocol === 'https:' && !url.port && !url.username && !url.password && !sent.auth
    && sent.protocol === url.protocol && sent.hostname === host && (sent.port ?? '') === url.port
    && HOSTNAME.test(host)
    && PUSH_HOSTS.some((h) => (h.startsWith('.') ? host.endsWith(h) : host === h));
}

function endpointInput(value: unknown): string {
  if (!isPushEndpoint(value)) throw invalid('endpoint must be a push service address.');
  return value;
}

const bytesOf = (value: unknown, length: number) => typeof value === 'string'
  && /^[A-Za-z0-9_-]+={0,2}$/.test(value) && Buffer.from(value, 'base64url').length === length;

function subscriptionInput(input) {
  const endpoint = endpointInput(input.endpoint);
  const { p256dh, auth } = input.keys ?? {};
  if (!bytesOf(p256dh, 65) || !bytesOf(auth, 16)) throw invalid('keys must be the p256dh and auth values of the subscription.');
  return { endpoint, p256dh: p256dh as string, auth: auth as string };
}

export { subscriptionInput, endpointInput, isPushEndpoint };
