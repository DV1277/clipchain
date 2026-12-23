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
  // Only a host's own header is believed, because the host writes it over
  // whatever the browser sent: x-real-ip on Vercel, and on Netlify the one
  // named in CLIENT_IP_HEADER (x-nf-client-connection-ip). Anywhere else a
  // browser could choose it, so nothing is passed on.
  const header = process.env.CLIENT_IP_HEADER || (process.env.VERCEL ? 'x-real-ip' : null)
  const ip = header ? request.headers.get(header) : null
  if (secret && ip) {
    headers.set(SECRET_HEADER, secret)
    headers.set(IP_HEADER, ip)
  }
  return NextResponse.next({ request: { headers } })
}
