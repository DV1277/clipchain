// What a browser sends to be notified, checked before it is stored.
//
// The server later makes a request to `endpoint`, so it must be one of the push
// services browsers really use. Anything else would let a caller point this
// server at an address of their choosing.
import { invalid } from '../lib/validate.ts';

const PUSH_HOSTS = [
  'fcm.googleapis.com', // Chrome, Brave, Samsung Internet
  'android.googleapis.com',
  '.push.services.mozilla.com', // Firefox
  '.push.apple.com', // Safari and iPhone
  '.notify.windows.com', // Edge
];

function endpointInput(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2000) throw invalid('endpoint must be a push service address.');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalid('endpoint must be a push service address.');
  }
  const host = url.hostname;
  const known = PUSH_HOSTS.some((h) => (h.startsWith('.') ? host.endsWith(h) : host === h));
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !known) {
    throw invalid('endpoint must be a push service address.');
  }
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

export { subscriptionInput, endpointInput };
