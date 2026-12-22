// Account calls. The contract is shared/account.ts. Everything goes to /api on
// the website's own origin, so the session cookie is first-party.
import type {
  AuthConfig,
  ChainFilter,
  ChainResponse,
  ClaimResponse,
  ClipResponse,
  DeleteClipResponse,
  DeleteMeResponse,
  HandoffCreateResponse,
  HandoffResponse,
  JoinResponse,
  MeResponse,
  SignedSiws,
  SiwsInput,
  SiwsPurpose,
  SiwsVerifyResponse,
  WalletAttachResponse,
  WalletsResponse,
} from '@shared/account.ts'
import type { ApiConfig } from '@shared/api.ts'
import { API_BASE, ApiError } from '@/score/api'

export type AccountConfig = ApiConfig & { auth?: AuthConfig }

/** Errors arrive in two shapes (`{error:{code}}` and, from /api/auth, `{code}`); both become ApiError. */
export async function call<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    })
  } catch {
    throw new ApiError('unreachable', 0)
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    throw new ApiError(data?.error?.code ?? data?.code ?? (response.status === 429 ? 'rate_limited' : 'unknown'), response.status)
  }
  return data as T
}

const id = encodeURIComponent

export const getMe = () => call<MeResponse>('GET', '/me')
export const setHandle = (handle: string) => call<MeResponse>('PATCH', '/me', { handle })
export const deleteMe = () => call<DeleteMeResponse>('DELETE', '/me')
export const removeMethod = (kind: string, methodId: string) => call<MeResponse>('DELETE', `/me/methods/${id(kind)}/${id(methodId)}`)

export const siwsNonce = (purpose: SiwsPurpose) => call<SiwsInput>('POST', '/auth/siws/nonce', { purpose })
export const siwsSignIn = (signed: SignedSiws) => call<SiwsVerifyResponse>('POST', '/auth/sign-in/siws', signed)
export const addWallet = (signed: SignedSiws) => call<WalletAttachResponse>('POST', '/me/wallets', signed)
export const joinWallet = (joinToken: string) => call<JoinResponse>('POST', '/me/wallets/join', { joinToken })
export const makeMain = (address: string) => call<WalletsResponse>('PUT', `/me/wallets/${id(address)}/primary`)
export const removeWallet = (address: string) => call<WalletsResponse>('DELETE', `/me/wallets/${id(address)}`)

export const sendCode = (email: string) => call<unknown>('POST', '/auth/email-otp/send-verification-otp', { email, type: 'sign-in' })
export const signInCode = (email: string, otp: string) => call<unknown>('POST', '/auth/sign-in/email-otp', { email, otp })
export const socialUrl = (provider: 'google' | 'apple', callbackURL: string, link = false) =>
  call<{ url: string }>('POST', link ? '/auth/link-social' : '/auth/sign-in/social', { provider, callbackURL })
export const signOut = () => call<unknown>('POST', '/auth/sign-out', {})
export const revokeSessions = () => call<unknown>('POST', '/auth/revoke-sessions', {})

/** The passkey endpoints, with the browser's own dialogs loaded only when used. */
export async function signInPasskey() {
  const [{ startAuthentication }, options] = await Promise.all([
    import('@simplewebauthn/browser'),
    call<Parameters<typeof import('@simplewebauthn/browser').startAuthentication>[0]['optionsJSON']>('GET', '/auth/passkey/generate-authenticate-options'),
  ])
  const response = await startAuthentication({ optionsJSON: options })
  await call('POST', '/auth/passkey/verify-authentication', { response })
}

export async function registerPasskey(name: string) {
  const [{ startRegistration }, options] = await Promise.all([
    import('@simplewebauthn/browser'),
    call<Parameters<typeof import('@simplewebauthn/browser').startRegistration>[0]['optionsJSON']>(
      'GET',
      `/auth/passkey/generate-register-options?name=${id(name)}`,
    ),
  ])
  const response = await startRegistration({ optionsJSON: options })
  await call('POST', '/auth/passkey/verify-registration', { response, name })
}

export const getChain = (filter: ChainFilter, cursor?: string | null, limit = 20) =>
  call<ChainResponse>('GET', `/clips?filter=${filter}&limit=${limit}${cursor ? `&cursor=${id(cursor)}` : ''}`)
export const renameClip = (clipId: string, title: string) => call<ClipResponse>('PATCH', `/clips/${id(clipId)}`, { title })
export const deleteClip = (clipId: string) => call<DeleteClipResponse>('DELETE', `/clips/${id(clipId)}`)

export const claimClip = (clipId: string, walletAddress: string) => call<ClaimResponse>('POST', `/clips/${id(clipId)}/claim`, { walletAddress })
export const createHandoff = (clipId: string) => call<HandoffCreateResponse>('POST', '/handoffs', { clipId })
export const getHandoff = (code: string) => call<HandoffResponse>('GET', `/handoffs/${id(code)}`)
export const claimHandoff = (code: string, body: { walletAddress: string; message: string; signature: string }) =>
  call<ClaimResponse>('POST', `/handoffs/${id(code)}/claim`, body)
