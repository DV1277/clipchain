// What this device can do. Call in the browser only.

/** iPhone and iPad, including an iPad that says it is a Mac. */
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

/** Opened as an installed app. */
export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

/** An iPhone browser that can add to the Home Screen. In-app browsers cannot, and have no `standalone`. */
export const canAddToHome = () => isIOS() && 'standalone' in navigator && !isStandalone()
