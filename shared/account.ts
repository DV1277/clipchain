// Accounts, wallets, sign-in and claiming: what the sign-in and claim screens
// send and get back. The server side is in backend/src/auth/ and
// backend/src/routes/{me,wallets,chain,claim,handoffs}.ts.
//
// Call everything on the SAME ORIGIN as the website (fetch('/api/...'), never
// the API's own address). Next rewrites /api/* to the backend, so the session
// cookie is first-party. The cookie is httpOnly: the website never reads it and
// asks GET /api/me who is signed in.
//
// Two error shapes:
//   /api/auth/*        { code, message }                 (Better Auth's shape)
//   everything else    { error: { code, message } }      (ApiErrorBody)
// Match on the code; the website owns the wording.
import type { Claim, Clip } from './api.ts'

// ---------------------------------------------------------------- errors -----

export interface ApiErrorBody {
  error: { code: AccountErrorCode | (string & {}); message: string }
}

export interface AuthErrorBody {
  code?: AuthErrorCode | (string & {})
  message?: string
}

export type AccountErrorCode =
  | 'invalid_request' // 400
  | 'invalid_id' // 400
  | 'delete_unavailable' // 409  this clip or account cannot be deleted for now
  | 'invalid_message' // 400  the signed text is not the one the server issued
  | 'wrong_domain' // 400
  | 'wrong_network' // 400
  | 'nonce_expired' // 410  older than 5 minutes, or already used
  | 'bad_signature' // 401
  | 'not_signed_in' // 401
  | 'sign_in_required' // 403  a temporary account cannot do this
  | 'forbidden_origin' // 403  a cross-site request
  | 'not_found' // 404  also for another account's clip
  | 'handle_invalid' // 400
  | 'handle_taken' // 409
  | 'last_sign_in_method' // 409
  | 'join_expired' // 410  ask for a new signature
  | 'clip_busy' // 409
  | 'wallet_not_verified' // 403  add the wallet to the account first
  | 'not_eligible' // 422
  | 'already_claimed' // 409
  | 'clip_blocked' // 409  taken down after a report: no bounty
  | 'daily_cap_reached' // 429
  | 'payout_unavailable' // 503  nothing was sent
  | 'handoff_not_found' // 404
  | 'handoff_expired' // 410
  | 'handoff_used' // 410
  | 'rate_limited' // 429

// Codes from /api/auth/*. Better Auth has more; these are the ones a screen
// should word itself. Its own rate limit answers 429 with a message and no code,
// and an X-Retry-After header.
export type AuthErrorCode =
  | 'invalid_message'
  | 'wrong_domain'
  | 'wrong_network'
  | 'nonce_expired'
  | 'bad_signature'
  | 'sign_in_required'
  | 'INVALID_OTP'
  | 'OTP_EXPIRED'
  | 'TOO_MANY_ATTEMPTS' // 5 wrong tries: ask for a new code
  | 'too_many_codes' // 5 codes per address per hour

// ------------------------------------------------------------ /api/config ----

/** `auth` in GET /api/config. Show a button only when its flag is true. */
export interface AuthConfig {
  wallet: boolean
  google: boolean
  apple: boolean
  email: boolean
  passkey: boolean
}

// ------------------------------------------- Better Auth's own endpoints -----
//
// Use the Better Auth browser client (better-auth/client with emailOTPClient
// and @better-auth/passkey/client), or call these directly. All are POST with a
// JSON body unless marked GET.
//
//   /api/auth/sign-in/social           { provider: 'google' | 'apple', callbackURL }
//                                      -> { url } to send the browser to
//   /api/auth/link-social              { provider, callbackURL }  add to this account
//   /api/auth/email-otp/send-verification-otp   { email, type: 'sign-in' }
//   /api/auth/sign-in/email-otp        { email, otp }
//   /api/auth/passkey/...              (passkey client; adding one needs a
//                                      real account signed in within the last day)
//   /api/auth/sign-out                 {}
//   /api/auth/revoke-sessions          {}   "sign out everywhere", this one too
//
// Do not read the account from /api/auth/get-session: wallet users carry a
// placeholder email there. Use GET /api/me.

// ------------------------------------------------- Sign In With Solana -------

export type SiwsPurpose = 'sign-in' | 'add-wallet'

/** POST /api/auth/siws/nonce. 'add-wallet' needs a signed-in, real account. */
export interface SiwsNonceRequest {
  purpose?: SiwsPurpose // default 'sign-in'
}

/**
 * Everything but the address. Pass it, unchanged, as the input of the wallet
 * standard's `solana:signIn` (the wallet fills in the address), or add the
 * address and build the text with formatSiwsMessage for `signMessage`.
 */
export interface SiwsInput {
  domain: string
  statement: string
  uri: string
  version: '1'
  chainId: string // 'devnet' (or 'localnet' on a developer's machine)
  nonce: string // one use, 5 minutes
  issuedAt: string // ISO 8601
  expirationTime: string // ISO 8601
}

/**
 * The exact text that is signed, in the Sign In With Solana (CAIP-122) layout.
 * Lines end with "\n" and there is no newline at the end:
 *
 *   {domain} wants you to sign in with your Solana account:
 *   {address}
 *
 *   {statement}
 *
 *   URI: {uri}
 *   Version: 1
 *   Chain ID: {chainId}
 *   Nonce: {nonce}
 *   Issued At: {issuedAt}
 *   Expiration Time: {expirationTime}
 *
 * The server builds the same text and compares the two character for character,
 * so no field may be added, dropped or reordered.
 */
export function formatSiwsMessage(input: SiwsInput & { address: string }): string {
  return [
    `${input.domain} wants you to sign in with your Solana account:`,
    input.address,
    '',
    input.statement,
    '',
    `URI: ${input.uri}`,
    `Version: ${input.version}`,
    `Chain ID: ${input.chainId}`,
    `Nonce: ${input.nonce}`,
    `Issued At: ${input.issuedAt}`,
    `Expiration Time: ${input.expirationTime}`,
  ].join('\n')
}

/**
 * What a wallet signed.
 * One-tap (`solana:signIn`): address = output.account.address,
 *   message = new TextDecoder().decode(output.signedMessage),
 *   signature = bs58(output.signature).
 * signMessage only: connect, message = formatSiwsMessage({ ...input, address }),
 *   signature = bs58(await signMessage(new TextEncoder().encode(message))).
 */
export interface SignedSiws {
  address: string
  message: string
  signature: string // base58, 64 bytes
}

/**
 * POST /api/auth/sign-in/siws (body: SignedSiws).
 * Signed out or temporary: use a 'sign-in' nonce, and it signs in. Signed in
 * with a real account: use an 'add-wallet' nonce, and it adds the wallet to
 * that account (tell the person which account that is). A 'sign-in' signature
 * is refused there, so a signature taken on another site cannot join accounts.
 */
export type SiwsVerifyResponse =
  | { status: 'signed_in'; userId: string; isNewUser: boolean }
  | WalletAttachResponse

// ------------------------------------------------------------- joining -------

export type WalletAttachResponse =
  | { status: 'wallet_added'; userId: string }
  /**
   * The wallet has its own account with clips. Nothing has changed. Ask
   * "This wallet already has {clipCount} clips. Bring them into this account?"
   * and on yes call POST /api/me/wallets/join with the token. On no, do nothing.
   */
  | { status: 'join_needed'; clipCount: number; joinToken: string; expiresAt: string }

/** POST /api/me/wallets/join. The token works once, for 5 minutes. */
export interface JoinRequest {
  joinToken: string
}
export interface JoinResponse {
  status: 'joined'
  movedClips: number
}

// ------------------------------------------------------------------ me -------

export interface Wallet {
  address: string
  isPrimary: boolean
  verifiedAt: string
}

export type SignInMethodKind = 'wallet' | 'google' | 'apple' | 'email' | 'passkey'

export interface SignInMethod {
  kind: SignInMethodKind
  /** The wallet address, account row or passkey to remove. 'email' cannot be removed. */
  id: string
  /** A shortened address, the email, or the passkey's name. */
  label: string
}

export interface Me {
  id: string
  handle: string | null
  role: 'user' | 'admin'
  /** True until they sign in: one clip, no wallets, nothing to manage. */
  isTemporary: boolean
  /** Null for wallet-only and temporary accounts. */
  email: string | null
  createdAt: string
}

/** GET /api/me (401 not_signed_in when there is no session) and PATCH /api/me. */
export interface MeResponse {
  user: Me
  wallets: Wallet[]
  methods: SignInMethod[]
}

/** PATCH /api/me. 3 to 20 characters of a-z, 0-9 and _. */
export interface MeUpdate {
  handle: string
}

/** DELETE /api/me. Also clears the cookie. */
export interface DeleteMeResponse {
  deleted: true
}

// GET /api/me/wallets                      -> WalletsResponse
// POST /api/me/wallets  (SignedSiws, nonce purpose 'add-wallet') -> WalletAttachResponse
// PUT /api/me/wallets/:address/primary     -> WalletsResponse
// DELETE /api/me/wallets/:address          -> WalletsResponse
// DELETE /api/me/methods/:kind/:id         -> MeResponse   (google, apple, passkey, wallet)
export interface WalletsResponse {
  wallets: Wallet[]
}

// ---------------------------------------------------------- your chain -------

export interface ChainClip extends Clip {
  titleSource: string | null // 'owner' once renamed
}

export type ChainFilter = 'all' | 'to_claim'

/** GET /api/clips?filter=all|to_claim&limit=1..50&cursor=... newest first. */
export interface ChainResponse {
  clips: ChainClip[]
  nextCursor: string | null
  /** Across all pages, whatever the filter: the green "UNCLAIMED" panel. */
  unclaimed: { count: number; lamports: number; sol: number }
}

/** PATCH /api/clips/:id */
export interface RenameClipRequest {
  title: string // 1 to 120 characters
}
export interface ClipResponse {
  clip: ChainClip
}

/** DELETE /api/clips/:id */
export interface DeleteClipResponse {
  deleted: true
}

// --------------------------------------------------------------- claim -------

/** POST /api/clips/:id/claim. The wallet must already be on the account. */
export interface ClaimRequest {
  walletAddress: string
}
/** status 'pending' means sent and not yet confirmed: poll GET /api/clips/:id. */
export interface ClaimResponse {
  claim: Claim
}

// ------------------------------------------------------------ handoffs -------
//
// For a phone or a second device where no wallet can connect. The link sets
// where one clip's bounty goes and nothing else; it signs nobody in.

/** POST /api/handoffs (signed in, temporary accounts too). */
export interface HandoffCreateRequest {
  clipId: string
}
export interface HandoffCreateResponse {
  code: string
  url: string // {website}/claim/{code}
  expiresAt: string // 10 minutes
}

/** GET /api/handoffs/:code */
export interface HandoffResponse {
  clip: { id: string; title: string | null; score: number | null }
  lamports: number
  sol: number
  network: string
  expiresAt: string
  /** Sign exactly this with the wallet that should be paid. */
  message: string
}

/**
 * POST /api/handoffs/:code/claim. `message` is HandoffResponse.message,
 * unchanged. The code works once. Answers ClaimResponse.
 */
export interface HandoffClaimRequest {
  walletAddress: string
  message: string
  signature: string // base58
}
