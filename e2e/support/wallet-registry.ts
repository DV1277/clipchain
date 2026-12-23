// Stands in for '@wallet-standard/app' when the repo's test wallet is bundled on
// its own: it announces the wallet the way a browser extension does, through the
// Wallet Standard's window events, so the site's own copy of the registry finds it.
type Api = { register: (wallet: unknown) => void }

export const getWallets = () => ({
  register(wallet: unknown) {
    const callback = ({ register }: Api) => register(wallet)
    const event = new Event('wallet-standard:register-wallet')
    Object.defineProperty(event, 'detail', { value: callback })
    window.dispatchEvent(event)
    window.addEventListener('wallet-standard:app-ready', (e) => callback((e as CustomEvent<Api>).detail))
  },
})
