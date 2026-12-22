// "Clipchain Test Wallet": a Wallet Standard wallet whose key lives in this
// browser, for walking through sign-in and claiming on a developer's machine.
// Registered only with NEXT_PUBLIC_TEST_WALLET=1 and never in a production
// build (see standard.ts). The key holds nothing and can move nothing.
//
// Switches, all in localStorage:
//   clipchain.testWallet.reject = 1    every request is refused, as if cancelled
//   clipchain.testWallet.noSignIn = 1  no one-tap, so connect then signMessage
//   clipchain.testWallet.hide = 1      not registered: a browser with no wallet
import { getWallets } from '@wallet-standard/app'
import type { Wallet, WalletAccount } from '@wallet-standard/base'
import bs58 from 'bs58'
import { formatSiwsMessage, type SiwsInput } from '@shared/account.ts'

const KEY = 'clipchain.testWallet.key'
const flag = (name: string) => window.localStorage.getItem(`clipchain.testWallet.${name}`) === '1'
const ICON: Wallet['icon'] =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI+PHJlY3Qgd2lkdGg9IjI0IiBoZWlnaHQ9IjI0IiByeD0iNiIgZmlsbD0iIzAzMDMwNSIvPjxwYXRoIGQ9Ik02IDdoMTJ2M2gtNC41djhoLTN2LThINnoiIGZpbGw9IiMxNGYxOTUiLz48L3N2Zz4='

async function keys() {
  let saved = window.localStorage.getItem(KEY)
  if (!saved) {
    const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair
    saved = JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey))
    window.localStorage.setItem(KEY, saved)
  }
  const jwk = JSON.parse(saved) as JsonWebKey
  const secret = await crypto.subtle.importKey('jwk', jwk, { name: 'Ed25519' }, false, ['sign'])
  const publicKey = Uint8Array.from(atob(jwk.x!.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  return { secret, publicKey }
}

export async function registerTestWallet() {
  if (flag('hide')) return
  const { secret, publicKey } = await keys()
  const account: WalletAccount = {
    address: bs58.encode(publicKey),
    publicKey,
    chains: ['solana:devnet'],
    features: ['solana:signIn', 'solana:signMessage'],
  }
  const refuse = () => {
    if (flag('reject')) throw Object.assign(new Error('User rejected the request.'), { code: 4001 })
  }
  const sign = async (message: Uint8Array) =>
    new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, secret, message as Uint8Array<ArrayBuffer>))

  const wallet: Wallet = {
    version: '1.0.0',
    name: 'Clipchain Test Wallet',
    icon: ICON,
    chains: ['solana:devnet'],
    accounts: [account],
    features: {
      'standard:connect': {
        version: '1.0.0',
        connect: async () => {
          refuse()
          return { accounts: [account] }
        },
      },
      'standard:events': { version: '1.0.0', on: () => () => {} },
      ...(!flag('noSignIn') && {
        'solana:signIn': {
          version: '1.0.0',
          signIn: async (input: SiwsInput) => {
            refuse()
            const signedMessage = new TextEncoder().encode(formatSiwsMessage({ ...input, address: account.address }))
            return [{ account, signedMessage, signature: await sign(signedMessage) }]
          },
        },
      }),
      'solana:signMessage': {
        version: '1.0.0',
        signMessage: async ({ message }: { message: Uint8Array }) => {
          refuse()
          return [{ signedMessage: message, signature: await sign(message) }]
        },
      },
    },
  }
  getWallets().register(wallet)
}
