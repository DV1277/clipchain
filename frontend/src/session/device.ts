// What this browser can do, asked only in the browser.
export const isIOS = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
export const isAndroid = () => /Android/.test(navigator.userAgent)
export const isPhone = () => isIOS() || isAndroid()

/** A universal link that opens `url` inside the wallet app's own browser. */
export const phantomBrowse = (url: string) =>
  `https://phantom.com/ul/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(window.location.origin)}`
export const solflareBrowse = (url: string) =>
  `https://solflare.com/ul/v1/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(window.location.origin)}`

export const PHANTOM_DOWNLOAD = 'https://phantom.com/download'

/** What the device calls its passkey, for the offer. */
export function passkeyQuestion() {
  const ua = navigator.userAgent
  if (/iPhone/.test(ua)) return 'Use Face ID next time?'
  if (isIOS()) return 'Use Face ID or Touch ID next time?'
  if (/Macintosh/.test(ua)) return 'Use Touch ID next time?'
  if (isAndroid()) return 'Use your screen lock next time?'
  if (/Windows/.test(ua)) return 'Use Windows Hello next time?'
  return 'Use a passkey next time?'
}

export function passkeyName() {
  const ua = navigator.userAgent
  if (/iPhone/.test(ua)) return 'iPhone'
  if (isIOS()) return 'iPad'
  if (/Macintosh/.test(ua)) return 'Mac'
  if (isAndroid()) return 'Android phone'
  if (/Windows/.test(ua)) return 'Windows PC'
  return 'Passkey'
}

/** The browser can keep a passkey on this device. */
export async function canKeepPasskey() {
  try {
    return Boolean(await window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.())
  } catch {
    return false
  }
}

export const shortAddress = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`
