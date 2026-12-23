// Each test gets its own visitor: its own cookies and storage, its own network
// address as far as the API's limits go, and (unless switched off) the test wallet.
import { randomInt } from 'node:crypto'
import { test as base, expect, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test'
import { WEB } from './env.ts'
import { testWalletScript } from './wallet.ts'

interface Visitor {
  wallet?: boolean
  /**
   * Send the picked file to the server as it is, by taking away the browser's
   * video encoder. The fake judges go by the file's hash, so this is what makes
   * a verdict predictable (support/video.ts).
   */
  untouched?: boolean
}

export async function prepare(context: BrowserContext, { wallet = true, untouched = false }: Visitor = {}) {
  const address = `10.${randomInt(1, 250)}.${randomInt(1, 250)}.${randomInt(1, 250)}`
  await context.route(`${WEB}/api/**`, (route) => route.continue({ headers: { ...route.request().headers(), 'x-real-ip': address } }))
  if (wallet) await context.addInitScript({ content: testWalletScript() })
  if (untouched) await context.addInitScript(() => Reflect.deleteProperty(window, 'VideoEncoder'))
}

/** A second person, or a second device. */
export async function newVisitor(browser: Browser, visitor: Visitor = {}, options: BrowserContextOptions = {}) {
  const context = await browser.newContext({ baseURL: WEB, serviceWorkers: 'block', ...options })
  await prepare(context, visitor)
  const page = await context.newPage()
  return { context, page }
}

export const test = base.extend<Visitor & { pageErrors: string[] }>({
  wallet: [true, { option: true }],
  untouched: [false, { option: true }],
  context: async ({ context, wallet, untouched }, use) => {
    await prepare(context, { wallet, untouched })
    await use(context)
  },
  // An uncaught error in the page fails the test that saw it.
  pageErrors: [
    async ({ context }, use) => {
      const errors: string[] = []
      const watch = (page: Page) => page.on('pageerror', (e) => errors.push(`${new URL(page.url()).pathname}: ${e.message}`))
      context.pages().forEach(watch)
      context.on('page', watch)
      await use(errors)
      expect(errors, 'uncaught errors in the page').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
