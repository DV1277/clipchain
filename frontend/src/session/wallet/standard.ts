// The wallets this browser has, through the Wallet Standard, and signing with
// them. This file is only ever reached through a dynamic import, so no wallet
// code loads before the sign-in or claim sheet opens.
import { getWallets } from '@wallet-standard/app'
import type { Wallet, WalletAccount } from '@wallet-standard/base'
import type { StandardConnectFeature, StandardEventsFeature } from '@wallet-standard/features'
import type { SolanaSignInFeature, SolanaSignMessageFeature } from '@solana/wallet-standard-features'
import bs58 from 'bs58'
import { formatSiwsMessage, type SignedSiws, type SiwsInput } from '@shared/account.ts'
import { ApiError } from '@/score/api'
import { isAndroid } from '../device'

type Features = Partial<StandardConnectFeature & StandardEventsFeature & SolanaSignInFeature & SolanaSignMessageFeature>

export interface FoundWallet {
  name: string
  icon: string
  handle: Wallet
}

const features = (wallet: Wallet) => wallet.features as Features

/** A Solana wallet that can prove who it is. */
const usable = (wallet: Wallet) =>
  wallet.chains.some((chain) => chain.startsWith('solana:')) &&
  Boolean(features(wallet)['solana:signIn'] || (features(wallet)['standard:connect'] && features(wallet)['solana:signMessage']))

let ready: Promise<void> | null = null

/** Wallets that are not browser extensions, added once. */
async function addOurOwn() {
  // Written out in full so that production builds drop the test wallet altogether.
  if (process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_TEST_WALLET === '1') {
    const { registerTestWallet } = await import('./testWallet')
    await registerTestWallet()
  }
  if (isAndroid()) {
    try {
      const mwa = await import('@solana-mobile/wallet-standard-mobile')
      mwa.registerMwa({
        appIdentity: { name: 'Clipchain', uri: window.location.origin, icon: 'logo.png' },
        authorizationCache: mwa.createDefaultAuthorizationCache(),
        chains: ['solana:devnet'],
        chainSelector: mwa.createDefaultChainSelector(),
        onWalletNotFound: mwa.createDefaultWalletNotFoundHandler(),
      })
    } catch {
      // Without it, Android still has the one-time link.
    }
  }
}

/** Calls `set` with the wallets found, now and as more announce themselves. Returns a stop function. */
export async function watchWallets(set: (wallets: FoundWallet[]) => void): Promise<() => void> {
  ready ??= addOurOwn().catch(() => {})
  await ready
  const registry = getWallets()
  const report = () =>
    set(
      registry
        .get()
        .filter(usable)
        .map((wallet) => ({ name: wallet.name, icon: wallet.icon, handle: wallet })),
    )
  const stops = [registry.on('register', report), registry.on('unregister', report)]
  report()
  return () => stops.forEach((stop) => stop())
}

/** The person said no, or closed the wallet. Not an error. */
export function isCancel(err: unknown) {
  const e = err as { code?: number | string; message?: string; name?: string } | null
  if (!e) return false
  if (e.code === 4001 || e.code === -3 || e.code === 'ERROR_ASSOCIATION_CANCELLED') return true
  if (e.name === 'NotAllowedError' || e.name === 'AbortError') return true
  return /reject|cancel|declin|denied|closed|user abort/i.test(e.message ?? '')
}

const solanaAccount = (accounts: readonly WalletAccount[]) =>
  accounts.find((a) => a.chains.some((chain) => chain.startsWith('solana:'))) ?? accounts[0]

async function connect(wallet: Wallet): Promise<WalletAccount> {
  const feature = features(wallet)['standard:connect']
  const account = solanaAccount(feature ? (await feature.connect()).accounts : wallet.accounts)
  if (!account) throw new ApiError('no_account', 0)
  return account
}

async function signBytes(wallet: Wallet, account: WalletAccount, text: string) {
  const feature = features(wallet)['solana:signMessage']
  if (!feature) throw new ApiError('cannot_sign', 0)
  const [output] = await feature.signMessage({ account, message: new TextEncoder().encode(text) })
  return bs58.encode(output.signature)
}

/** Sign In With Solana: one tap where the wallet can, else connect and then sign the same text. */
export async function signSiws(wallet: Wallet, input: SiwsInput): Promise<SignedSiws> {
  const oneTap = features(wallet)['solana:signIn']
  if (oneTap) {
    const [output] = await oneTap.signIn(input)
    return {
      address: output.account.address,
      message: new TextDecoder().decode(output.signedMessage),
      signature: bs58.encode(output.signature),
    }
  }
  const account = await connect(wallet)
  const message = formatSiwsMessage({ ...input, address: account.address })
  return { address: account.address, message, signature: await signBytes(wallet, account, message) }
}

/** Signs exactly the text the server wrote, for a one-time claim link. */
export async function signText(wallet: Wallet, text: string) {
  const account = await connect(wallet)
  return { walletAddress: account.address, message: text, signature: await signBytes(wallet, account, text) }
}
