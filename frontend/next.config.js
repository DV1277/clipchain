/** @type {import('next').NextConfig} */
const nextConfig = {
  // The app serves one small logo, so the image optimiser is only attack surface.
  images: { unoptimized: true },
  // The repo has a second lockfile at its root. Without this Next guesses that folder.
  turbopack: { root: __dirname },
}
module.exports = nextConfig
