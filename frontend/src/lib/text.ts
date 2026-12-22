// Small formatting helpers shared by the score flow, the block page and the landing.

export const formatSol = (sol: number) =>
  sol.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 })

export const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`

/** "34 OF 52 MB". One decimal for small files, so the number is seen to move. */
export function formatSent(sent: number, total: number) {
  const digits = total < 10 * 1024 * 1024 ? 1 : 0
  const mb = (n: number) => (n / (1024 * 1024)).toFixed(digits)
  return `${mb(sent)} of ${mb(total)} MB`
}

export const formatClock = (seconds: number) => {
  const whole = Math.floor(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

export const capitalise = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
