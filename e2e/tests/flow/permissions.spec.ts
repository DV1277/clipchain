// Section 11, "Permissions": another person cannot read, claim, share or delete
// your clip. Every request below is made by their browser, with their cookies.
import type { Page } from '@playwright/test'
import { clipIdOf, score, signInFromHeader, verdict } from '../../support/app.ts'
import { expect, newVisitor, test } from '../../support/fixtures.ts'
import { makeVideo } from '../../support/video.ts'

const call = (page: Page, method: string, path: string, body?: unknown) =>
  page.evaluate(
    async ([method, path, body]) => {
      const res = await fetch(path as string, {
        method: method as string,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      })
      const type = res.headers.get('content-type') ?? ''
      return { status: res.status, data: type.includes('json') ? await res.json() : null }
    },
    [method, path, body] as const,
  )

const walletOf = async (page: Page) => (await call(page, 'GET', '/api/me')).data.wallets[0].address as string

test('another account cannot read the still, claim, rename, delete or share your clip', async ({ page, browser }) => {
  test.slow()
  await page.goto('/score')
  await signInFromHeader(page)
  await page.addInitScript(() => Reflect.deleteProperty(window, 'VideoEncoder'))
  await score(page, makeVideo({ want: 'rare', name: 'mine' }))
  const id = clipIdOf(page)!
  const mine = (await call(page, 'GET', `/api/clips/${id}`)).data
  expect(mine.isOwner).toBe(true)
  const still = new URL(mine.stillUrl).pathname
  expect((await call(page, 'GET', still)).status).toBe(200)

  const other = await newVisitor(browser)
  await other.page.goto('/score')
  await signInFromHeader(other.page)
  const theirWallet = await walletOf(other.page)

  await test.step('their view of the block', async () => {
    await other.page.goto(`/clip/${id}`)
    await expect(verdict(other.page)).toBeVisible()
    await expect(verdict(other.page).getByRole('button', { name: 'Claim it' })).toHaveCount(0)
    await expect(verdict(other.page).getByRole('img', { name: /pattern made from the file/ })).toBeVisible()
    await expect(other.page.getByText(/feel right\?/)).toHaveCount(0)
  })

  await test.step('read', async () => {
    const seen = (await call(other.page, 'GET', `/api/clips/${id}`)).data
    expect(seen.isOwner).toBe(false)
    expect(seen.stillUrl).toBeNull()
    expect((await call(other.page, 'GET', still)).status).toBe(404)
    expect((await call(other.page, 'GET', `/api/uploads/${id}`)).status).toBe(404)
    expect((await call(other.page, 'GET', `/api/clips/${id}/share`)).status).toBe(404)
    const chain = (await call(other.page, 'GET', '/api/clips')).data
    expect(chain.clips).toEqual([])
  })

  await test.step('claim, rename, share and delete', async () => {
    const refused = [
      ['claim', 'POST', `/api/clips/${id}/claim`, { walletAddress: theirWallet }],
      ['claim link', 'POST', '/api/handoffs', { clipId: id }],
      ['rename', 'PATCH', `/api/clips/${id}`, { title: 'Theirs now' }],
      ['share', 'POST', `/api/clips/${id}/share`, { title: 'Theirs', confirmations: { peopleAgreed: true, noPrivatePlaces: true, publicUntilTakenDown: true } }],
      ['take down', 'DELETE', `/api/clips/${id}/share`, undefined],
      ['delete', 'DELETE', `/api/clips/${id}`, undefined],
    ] as const
    for (const [what, method, path, body] of refused) {
      const { status } = await call(other.page, method, path, body)
      expect([403, 404], `${what} answered ${status}`).toContain(status)
    }
  })

  await test.step('nothing changed for the owner', async () => {
    const now = (await call(page, 'GET', `/api/clips/${id}`)).data
    expect(now.title).toBe(mine.title)
    expect(now.claim).toBeNull()
    expect(now.isOwner).toBe(true)
  })

  await test.step('signed out, and after a claim the wallet is the owner’s business', async () => {
    const claimed = await call(page, 'POST', `/api/clips/${id}/claim`, { walletAddress: await walletOf(page) })
    expect(claimed.status).toBe(200)
    const nobody = await newVisitor(browser, { wallet: false })
    await nobody.page.goto(`/clip/${id}`)
    await expect(verdict(nobody.page)).toBeVisible()
    for (const seen of [nobody.page, other.page]) {
      const clip = (await call(seen, 'GET', `/api/clips/${id}`)).data
      expect(clip.claim.walletAddress).toBeNull()
    }
    expect((await call(nobody.page, 'DELETE', `/api/clips/${id}`)).status).toBe(401)
    await nobody.context.close()
  })
  await other.context.close()
})
