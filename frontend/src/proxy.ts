// Tells the API who is asking. The browser calls /api on this website and
// next.config.js forwards it to the API, which then sees only this website's
// host. So the visitor's address goes along in a header, with a secret the API
// shares (PROXY_SECRET), and no browser can write either one.
import { NextResponse, type NextRequest } from 'next/server'

// Read by backend/src/lib/ip.ts.
const SECRET_HEADER = 'x-clipchain-proxy-secret'
const IP_HEADER = 'x-clipchain-client-ip'

// Spelled out in both cases: the rewrite and the API ignore the case of /api,
// and a matcher does not, so /API/... would otherwise go by unmarked.
export const config = { matcher: '/:api([Aa][Pp][Ii])/:path*' }

export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers)
  headers.delete(SECRET_HEADER)
  headers.delete(IP_HEADER)

  const secret = process.env.PROXY_SECRET
  // Only Vercel's own header is believed: Vercel writes it over whatever the
  // browser sent. Elsewhere a browser could choose it, so nothing is passed on.
  const ip = process.env.VERCEL ? request.headers.get('x-real-ip') : null
  if (secret && ip) {
    headers.set(SECRET_HEADER, secret)
    headers.set(IP_HEADER, ip)
  }
  return NextResponse.next({ request: { headers } })
}
