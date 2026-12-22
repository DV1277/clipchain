// Small things this browser remembers about signing in. Storage can be blocked
// (some private windows); forgetting is then the only cost.
export interface LastUsed {
  kind: 'wallet' | 'google' | 'apple' | 'email' | 'passkey'
  /** The wallet's name. */
  name?: string
}

/** Left behind before a trip to Google or Apple, and picked up on the way back. */
export interface PendingSocial {
  kind: 'google' | 'apple'
  claimClipId?: string
  at: number
}

const read = <T,>(key: string): T | null => {
  try {
    return JSON.parse(window.localStorage.getItem(`clipchain.${key}`) ?? 'null') as T
  } catch {
    return null
  }
}

const write = (key: string, value: unknown) => {
  try {
    if (value === null) window.localStorage.removeItem(`clipchain.${key}`)
    else window.localStorage.setItem(`clipchain.${key}`, JSON.stringify(value))
  } catch {
    // Blocked. Nothing to remember with.
  }
}

export const lastUsed = () => read<LastUsed>('lastSignIn')
export const rememberUsed = (used: LastUsed) => write('lastSignIn', used)
export const passkeyOffered = () => read<boolean>('passkeyOffered') === true
export const markPasskeyOffered = () => write('passkeyOffered', true)
export const pendingSocial = () => read<PendingSocial>('pendingSocial')
export const setPendingSocial = (pending: PendingSocial | null) => write('pendingSocial', pending)
