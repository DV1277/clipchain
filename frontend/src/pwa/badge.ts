// The number on the app's icon: bounties waiting to be claimed. Works in a page
// and in the service worker; does nothing where the browser has no badges.
type Badges = { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> }

export async function setBadge(count: number) {
  const nav = (globalThis as { navigator?: unknown }).navigator as Badges | undefined
  try {
    if (count > 0) await nav?.setAppBadge?.(count)
    else await nav?.clearAppBadge?.()
  } catch {
    // Not installed, or badges are not allowed.
  }
}
