const path = require('path')

// Where the API runs. The website passes /api/* on to it, so the browser talks
// to one address and the sign-in cookie is first-party.
const API_ORIGIN = (process.env.API_ORIGIN || 'http://localhost:3001').replace(/\/+$/, '')

/** @type {import('next').NextConfig} */
const nextConfig = {
  // The app serves one small logo, so the image optimiser is only attack surface.
  images: { unoptimized: true },
  // The repo root, so the website can read the shared/ folder next to it.
  turbopack: { root: path.join(__dirname, '..') },
  outputFileTracingRoot: path.join(__dirname, '..'),
  rewrites: async () => [{ source: '/api/:path*', destination: `${API_ORIGIN}/api/:path*` }],
}
module.exports = nextConfig
