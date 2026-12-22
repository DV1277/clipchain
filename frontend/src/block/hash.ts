// A block's face for people who may not see the video: one square for each of
// the 64 characters of the file's SHA-256. Also drawn on share images.
const INK = ['#0e0e16', '#0e0e16', '#12121c', '#171728', '#1d1d30', '#241a44', '#3a2a63', '#3a2a63', '#4d2f8a', '#6a35c4', '#9945ff', '#9945ff', '#0f7a50', '#14f195', '#14f195', '#e9fff4']

export function hashColors(sha256: string | null): string[] {
  // No fingerprint yet: a plain checkerboard, so there is still a block to see.
  if (!sha256) return Array.from({ length: 64 }, (_, i) => (((i >> 3) + i) % 2 ? '#181824' : '#242434'))
  const hex = sha256.padEnd(64, '0').slice(0, 64)
  return Array.from(hex, (c) => INK[parseInt(c, 16) || 0])
}
