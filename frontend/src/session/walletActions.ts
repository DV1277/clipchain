// Proving a wallet to the server. The wallet code itself arrives with the
// wallet the person tapped (wallet/standard.ts, loaded by useWallets).
import type { Wallet } from '@wallet-standard/base'
import type { SiwsInput, SiwsPurpose } from '@shared/account.ts'
import * as api from './api'

// A server code lasts five minutes. Asking before the tap keeps the tap close
// to the wallet's own window, which some phones insist on.
const FRESH_MS = 4 * 60_000
const waiting = new Map<SiwsPurpose, { at: number; input: Promise<SiwsInput> }>()

export function prepareNonce(purpose: SiwsPurpose) {
  const ready = waiting.get(purpose)
  if (ready && Date.now() - ready.at < FRESH_MS) return ready.input
  const input = api.siwsNonce(purpose)
  waiting.set(purpose, { at: Date.now(), input })
  input.catch(() => waiting.delete(purpose))
  return input
}

async function sign(purpose: SiwsPurpose, wallet: Wallet) {
  const [standard, input] = await Promise.all([import('./wallet/standard'), prepareNonce(purpose)])
  try {
    return await standard.signSiws(wallet, input)
  } finally {
    // One use each: the next try asks for a new one.
    waiting.delete(purpose)
  }
}

// Someone already signed in (not temporarily) is adding the wallet, and the
// server takes only an 'add-wallet' nonce for that.
export const signInWithWallet = async (wallet: Wallet, purpose: SiwsPurpose = 'sign-in') => {
  const signed = await sign(purpose, wallet)
  return { address: signed.address, result: await api.siwsSignIn(signed) }
}

export const addWalletToAccount = async (wallet: Wallet) => {
  const signed = await sign('add-wallet', wallet)
  return { address: signed.address, result: await api.addWallet(signed) }
}

export const wasCancelled = async (err: unknown) => (await import('./wallet/standard')).isCancel(err)
