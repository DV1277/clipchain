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

// The address the host itself saw, or null. Only what the host writes is
// believed. Vercel writes x-real-ip over whatever the browser sent. Netlify's
// middleware does not get x-nf-client-connection-ip, but Netlify adds the
// address it saw to the end of x-forwarded-for, after anything the browser
// sent, so there only the last entry counts (CLIENT_IP_HEADER=x-forwarded-for).
// Anywhere else a browser could choose the value, so nothing is passed on.
function clientIp(request: NextRequest): string | null {
  const name = (process.env.CLIENT_IP_HEADER || (process.env.VERCEL ? 'x-real-ip' : '')).toLowerCase()
  const value = name ? request.headers.get(name) : null
  if (!value) return null
  const ip = name === 'x-forwarded-for' ? value.split(',').at(-1) : value
  return ip?.trim() || null
}

export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers)
  headers.delete(SECRET_HEADER)
  headers.delete(IP_HEADER)

  const secret = process.env.PROXY_SECRET
  const ip = clientIp(request)
  if (secret && ip) {
    headers.set(SECRET_HEADER, secret)
    headers.set(IP_HEADER, ip)
  }
  return NextResponse.next({ request: { headers } })
}
