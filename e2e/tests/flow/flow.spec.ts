// Plan section 11, "Whole flow": pick, score, sign in, claim, your chain, sign out.
// (Sharing and taking down belong to the Watch screens and are tested with them.)
import type { Page } from '@playwright/test'
import {
  chooseTestWallet, clipIdOf, finishSignIn, feedButton, openScore, pickAndOpenTrim, score, sheet, signInFromHeader,
  tickAndFeed, tickBox, verdict, waitForVerdict,
} from '../../support/app.ts'
import { expect, newVisitor, test } from '../../support/fixtures.ts'
import { makeVideo } from '../../support/video.ts'

/** Keeps every line the machine showed while chewing. */
const recordStages = (page: Page) =>
  page.addInitScript(() => {
    const seen: string[] = ((window as never as { stages: string[] }).stages = [])
    new MutationObserver(() => {
      const line = document.querySelector('.chew__line')?.textContent
      if (line && seen.at(-1) !== line) seen.push(line)
    }).observe(document, { subtree: true, childList: true, characterData: true })
  })

const stagesSeen = (page: Page) => page.evaluate(() => (window as never as { stages: string[] }).stages)

/** Holds the button, as a mouse or finger does. */
async function holdToSend(page: Page) {
  const button = sheet(page).getByRole('button', { name: 'Send it' })
  // Measured twice, so that a sheet still sliding in is not pressed where it was.
  await expect(async () => {
    const before = await button.boundingBox()
    await page.waitForTimeout(150)
    expect(await button.boundingBox()).toEqual(before)
  }).toPass()
  await button.hover()
  await page.mouse.down()
  await page.waitForTimeout(1100)
  await page.mouse.up()
}

test('pick to claim, then your chain, rename, delete and sign out', async ({ page }) => {
  test.slow()
  await recordStages(page)
  const first = makeVideo({ seconds: 12, name: 'first' })

  await test.step('pick a video and trim it', async () => {
    await openScore(page)
    await pickAndOpenTrim(page, first)
    const end = page.getByRole('slider', { name: 'End of the moment' })
    for (let i = 0; i < 6; i++) await end.press('ArrowLeft')
    await expect(end).toHaveAttribute('aria-valuenow', '9')
    await expect(page.locator('.trim__readout')).toContainText('9 s of 60 max')
  })

  await test.step('feeding without the tick asks for it and sends nothing', async () => {
    let sent = 0
    page.on('request', (r) => r.url().includes('/api/uploads') && sent++)
    await feedButton(page).click()
    await expect(page.getByRole('alert').filter({ hasText: 'Tick this first' })).toBeVisible()
    expect(sent).toBe(0)
  })

  const firstId = await test.step('tick, feed, watch the stages, see the verdict', async () => {
    const started = Date.now()
    await tickAndFeed(page)
    await waitForVerdict(page)
    test.info().annotations.push({ type: 'seconds from Feed it to verdict', description: String((Date.now() - started) / 1000) })
    const seen = await stagesSeen(page)
    test.info().annotations.push({ type: 'stages', description: seen.join(' > ') })
    expect(seen.join(' '), 'a stage reported by the server was shown').toMatch(/Reading frames|Hunting for copies|Weighing the odds/)
    // The bottom bar returns for the verdict.
    await expect(page.locator('.app__tabs')).toBeAttached()
    return clipIdOf(page)!
  })

  await test.step('a second clip signed out gets "Lock it in"', async () => {
    await page.getByRole('button', { name: /^Feed it another$/ }).first().click()
    await expect(page.locator('.r-goo__canvas')).toBeAttached()
    // Sent untouched, so that the fake judges call it rare.
    await page.evaluate(() => Reflect.deleteProperty(window, 'VideoEncoder'))
    await pickAndOpenTrim(page, makeVideo({ want: 'rare', name: 'second' }))
    await tickAndFeed(page)
    await expect(sheet(page)).toContainText('Lock it in')
    await expect(sheet(page)).toContainText('your one clip before signing in')
  })

  const secondId = await test.step('signing in with the wallet scores the waiting upload', async () => {
    await chooseTestWallet(page)
    await finishSignIn(page)
    await waitForVerdict(page)
    await expect(verdict(page).getByRole('heading', { level: 1 })).toContainText('out of 10')
    const id = clipIdOf(page)!
    expect(id).not.toBe(firstId)
    return id
  })

  await test.step('claim with the fake payout and see Sent', async () => {
    await verdict(page).getByRole('button', { name: 'Claim it' }).click()
    await expect(sheet(page)).toContainText(/Send 0\.\d+\sSOL to your wallet\?/)
    await expect(sheet(page)).toContainText('Paid by Clipchain')
    await expect(sheet(page)).toContainText('None, it’s test money')
    await holdToSend(page)
    await expect(sheet(page).getByRole('button', { name: 'Sent' })).toBeVisible({ timeout: 30_000 })
    await expect(sheet(page).getByRole('link', { name: /See the transaction/ })).toHaveAttribute('href', /explorer\.solana\.com.*cluster=devnet/)
    await sheet(page).getByRole('button', { name: 'Close' }).click()
    await expect(sheet(page)).toBeHidden()
    await expect(verdict(page)).toContainText('Claimed')
  })

  await test.step('your chain shows both', async () => {
    await page.getByRole('banner').getByRole('link', { name: 'Your chain' }).click()
    await expect(page.locator('.cb')).toHaveCount(2)
    await expect(page.locator(`.cb a[href="/clip/${firstId}"]`)).toBeVisible()
    await expect(page.locator(`.cb a[href="/clip/${secondId}"]`)).toContainText('Claimed')
  })

  await test.step('rename', async () => {
    const block = page.locator('.cb', { has: page.locator(`a[href="/clip/${firstId}"]`) })
    await block.getByRole('button', { name: /rename or delete/i }).click()
    await page.getByRole('menuitem', { name: 'Rename' }).click()
    await sheet(page).getByLabel('Title').fill('Renamed by the test')
    await sheet(page).getByRole('button', { name: 'Save' }).click()
    await expect(sheet(page)).toBeHidden()
    await expect(block).toContainText('Renamed by the test')
    await page.reload()
    await expect(block).toContainText('Renamed by the test')
  })

  await test.step('delete', async () => {
    const block = page.locator('.cb', { has: page.locator(`a[href="/clip/${firstId}"]`) })
    await block.getByRole('button', { name: /rename or delete/i }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await expect(sheet(page)).toContainText('can’t be paid twice')
    await sheet(page).getByRole('button', { name: 'Delete block' }).click()
    await expect(sheet(page)).toBeHidden()
    await expect(page.locator('.cb')).toHaveCount(1)
    await page.goto(`/clip/${firstId}`)
    await expect(page.getByRole('heading', { name: 'No block here' })).toBeVisible()
  })

  await test.step('sign out', async () => {
    await page.goto('/you')
    await page.getByRole('button', { name: 'Sign out', exact: true }).first().click()
    await expect(page.getByRole('banner').getByRole('button', { name: 'Sign in' })).toBeVisible()
    await page.goto('/chain')
    await expect(page.getByText('Sign in to see your chain.')).toBeAttached()
  })
})

test('a second device claims through the one-time link', async ({ page, browser }) => {
  test.slow()
  await page.addInitScript(() => Reflect.deleteProperty(window, 'VideoEncoder'))
  await score(page, makeVideo({ want: 'rare', name: 'handoff' }))
  await verdict(page).getByRole('button', { name: 'Claim it' }).click()
  await expect(sheet(page)).toContainText('Sign in to claim')

  const made = page.waitForResponse((r) => r.url().endsWith('/api/handoffs') && r.request().method() === 'POST')
  await sheet(page).getByText('Claim without signing in').click()
  const { url } = await (await made).json()
  await expect(sheet(page).getByRole('img', { name: /QR code/ })).toBeVisible()

  const phone = await newVisitor(browser)
  await phone.page.goto(new URL(url).pathname)
  await expect(phone.page.getByRole('heading', { level: 1 })).toContainText('SOL')
  await phone.page.getByRole('button', { name: /Clipchain Test Wallet/ }).click()
  await expect(phone.page.getByRole('heading', { name: 'Sent' })).toBeVisible({ timeout: 30_000 })
  await expect(phone.page.getByRole('link', { name: /See the transaction/ })).toBeVisible()
  // The link signs nobody in.
  const me = await phone.page.evaluate(() => fetch('/api/me').then((r) => r.status))
  expect(me).toBe(401)

  // The first screen learns of it by itself.
  await expect(sheet(page).getByRole('button', { name: 'Sent' })).toBeVisible({ timeout: 30_000 })

  // And the link does not work twice.
  await phone.page.reload()
  await expect(phone.page.getByRole('heading', { name: 'Link used up' })).toBeVisible()
  await phone.context.close()
})

test('the landing page hands a video to /score', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeAttached()
  await page.locator('#feed').scrollIntoViewIfNeeded()
  await expect(page.locator('#feed .r-goo__canvas')).toBeAttached()
  await page.locator('#feed input[type=file]').setInputFiles(makeVideo({ name: 'landing' }))
  await expect(page).toHaveURL(/\/score/)
  await expect(page.getByRole('heading', { name: 'Pick the moment' })).toBeVisible()
  await expect(tickBox(page)).not.toBeChecked()
})

test('a signed-in wallet sees "Sign in" go away and /app goes to /score', async ({ page }) => {
  await page.goto('/app')
  await expect(page).toHaveURL(/\/score$/)
  await signInFromHeader(page)
  await openScore(page)
})
