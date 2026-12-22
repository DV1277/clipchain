// The share target is handled by the service worker (src/pwa/sw.ts). This only
// answers when the worker is not running, without reading what was sent.
export function POST() {
  return new Response(null, { status: 303, headers: { Location: '/score?shared=failed' } })
}
