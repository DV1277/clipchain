// Section 11, "a full run by keyboard": pick through claim without touching the
// mouse, with the focus visible at each step.
import type { Locator, Page } from '@playwright/test'
import { sheet, verdict, waitForVerdict } from '../../support/app.ts'
import { expect, test } from '../../support/fixtures.ts'
import { makeVideo } from '../../support/video.ts'

// Still pictures, so the only thing that can change between two shots is the focus.
test.use({ untouched: true, contextOptions: { reducedMotion: 'reduce' } })

/** Safari reaches buttons and links with Option+Tab unless full keyboard access is on. */
const tabKey = (browserName: string) => (browserName === 'webkit' ? 'Alt+Tab' : 'Tab')

async function tabTo(page: Page, browserName: string, target: Locator, what: string) {
  await expect(target).toBeVisible()
  const there = () => target.evaluate((el) => el === document.activeElement || el.contains(document.activeElement)).catch(() => false)
  for (let i = 0; i < 80; i++) {
    if (await there()) return
    await page.keyboard.press(tabKey(browserName))
  }
  throw new Error(`The keyboard never reached ${what}.`)
}

/** Seen with and without the focus: if nothing near the control differs, nobody can see where they are. */
async function expectFocusVisible(page: Page, what: string) {
  const held = await page.evaluateHandle(() => document.activeElement as HTMLElement)
  // Entrances finished first.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))))
  const box = await held.evaluate((el) => {
    // A visually hidden input shows its focus on the label around it.
    let shown: HTMLElement = el
    while (shown.parentElement && (shown.getBoundingClientRect().width < 8 || shown.getBoundingClientRect().height < 8)) shown = shown.parentElement
    shown.scrollIntoView({ block: 'nearest' })
    const r = shown.getBoundingClientRect()
    return { x: r.x, y: r.y, width: r.width, height: r.height }
  })
  const size = page.viewportSize()!
  const x = Math.max(0, box.x - 12)
  const y = Math.max(0, box.y - 12)
  const clip = { x, y, width: Math.min(size.width, box.x + box.width + 12) - x, height: Math.min(size.height, box.y + box.height + 12) - y }
  expect(clip.width > 0 && clip.height > 0, `${what} is on screen`).toBe(true)

  const focused = await page.screenshot({ clip })
  await held.evaluate((el) => el.blur())
  const blurred = await page.screenshot({ clip })
  await held.evaluate((el) => el.focus({ focusVisible: true, preventScroll: true } as FocusOptions))
  await test.info().attach(`focus: ${what}`, { body: focused, contentType: 'image/png' })
  expect.soft(focused.equals(blurred), `no visible focus on ${what}`).toBe(false)
}

test('keyboard only: pick, trim, tick, feed, sign in, claim', async ({ page, browserName }) => {
  test.slow()
  const reach = async (target: Locator, what: string) => {
    await tabTo(page, browserName, target, what)
    await expectFocusVisible(page, what)
  }

  await page.goto('/score')
  await expect(page.locator('.r-goo__canvas')).toBeAttached()

  await reach(page.locator('input[type=file]'), 'the picker')
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press(browserName === 'webkit' ? 'Space' : 'Enter')
  await (await chooser).setFiles(makeVideo({ want: 'rare', name: 'keys' }))

  // The next screen takes the focus, so it is heard.
  await expect(page.getByRole('heading', { name: 'Pick the moment' })).toBeFocused()

  const end = page.getByRole('slider', { name: 'End of the moment' })
  await reach(page.getByRole('slider', { name: 'Start of the moment' }), 'the start handle')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('slider', { name: 'Start of the moment' })).toHaveAttribute('aria-valuenow', '0.5')
  await page.keyboard.press('Home')
  await reach(end, 'the end handle')

  await reach(page.getByRole('checkbox'), 'the tick box')
  await page.keyboard.press('Space')
  await expect(page.getByRole('checkbox')).toBeChecked()

  await reach(page.getByRole('button', { name: 'Feed it', exact: true }), 'Feed it')
  await page.keyboard.press('Enter')
  await waitForVerdict(page)
  await expect(verdict(page).getByRole('heading', { level: 1 })).toBeFocused()

  const claim = verdict(page).getByRole('button', { name: 'Claim it' })
  await reach(claim, 'Claim it')
  await page.keyboard.press('Enter')
  await expect(sheet(page)).toBeVisible()

  await reach(sheet(page).getByRole('button', { name: /Clipchain Test Wallet/ }), 'the wallet button')
  await page.keyboard.press('Enter')

  const send = sheet(page).getByRole('button', { name: 'Send it' })
  const notNow = sheet(page).getByRole('button', { name: 'Not now' })
  await expect(send.or(sheet(page).getByRole('button', { name: 'Add a passkey' }))).toBeVisible()
  if (!(await send.isVisible())) {
    // The passkey offer.
    await reach(notNow, 'Not now')
    await page.keyboard.press('Enter')
  }
  await reach(send, 'Send it')
  await page.keyboard.press('Enter')
  await expect(sheet(page).getByRole('button', { name: 'Sent' })).toBeVisible({ timeout: 30_000 })

  // The focus stays in the sheet while it is open, and goes somewhere sensible after.
  expect(await sheet(page).evaluate((s) => s.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toBeHidden()
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY')
})
