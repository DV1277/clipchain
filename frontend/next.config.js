const path = require('path')

/** @type {import('next').NextConfig} */
const nextConfig = {
  // The app serves one small logo, so the image optimiser is only attack surface.
  images: { unoptimized: true },
  // The repo root, so the website can read the shared/ folder next to it.
  turbopack: { root: path.join(__dirname, '..') },
  outputFileTracingRoot: path.join(__dirname, '..'),
}
module.exports = nextConfig
