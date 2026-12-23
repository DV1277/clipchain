// Section 11, "Whole flow" and "Bad files": copies and things that are not videos.
import type { Page } from '@playwright/test'
import { openScore, pick, pickAndOpenTrim, signInFromHeader, tickAndFeed, verdict, waitForVerdict } from '../../support/app.ts'
import { expect, test } from '../../support/fixtures.ts'
import { makeNotAVideo, makeVideo } from '../../support/video.ts'

/** Sent untouched, so the server sees the file's own bytes. */
test.use({ untouched: true })

const another = async (page: Page) => {
  await page.getByRole('button', { name: /Feed it another|Try another file/ }).first().click()
  await expect(page.locator('.r-goo__canvas')).toBeAttached()
}

async function feed(page: Page, file: string) {
  await pickAndOpenTrim(page, file)
  await tickAndFeed(page)
  await waitForVerdict(page)
}

const big = (page: Page) => verdict(page).getByRole('heading', { level: 1 })

test('the same file again, and a second pick from the same video, are SEEN IT BEFORE', async ({ page }) => {
  test.slow()
  await page.goto('/score')
  await signInFromHeader(page)
  await openScore(page)
  const file = makeVideo({ seconds: 8, want: 'rare', name: 'twice' })

  await feed(page, file)
  await expect(big(page)).toContainText('out of 10')

  await another(page)
  await feed(page, file)
  await expect(big(page)).toContainText('Seen it before')
  await expect(verdict(page)).toContainText('Each clip can be scored once.')
  await verdict(page).getByRole('button', { name: 'Go to your chain' }).click()
  await expect(page).toHaveURL(/\/chain$/)
  await expect(page.locator('.cb')).toHaveCount(2)

  // Another moment of the same video.
  await openScore(page)
  await pickAndOpenTrim(page, file)
  const start = page.getByRole('slider', { name: 'Start of the moment' })
  for (let i = 0; i < 8; i++) await start.press('ArrowRight')
  await tickAndFeed(page)
  await waitForVerdict(page)
  await expect(big(page)).toContainText('Seen it before')
  await expect(verdict(page)).toContainText('This video, or a part of it, was already fed in.')
})

test('a file that only claims to be a video is COULDN’T READ IT', async ({ page }) => {
  await openScore(page)
  await pick(page, makeNotAVideo())
  // This browser cannot play it, so it says so and lets the server check.
  await expect(page.getByRole('heading', { name: 'Got it' })).toBeVisible()
  await expect(page.getByText('This browser can’t play this format. The machine will check it.')).toBeVisible()
  await tickAndFeed(page)
  await waitForVerdict(page)
  await expect(big(page)).toContainText('Couldn’t read it')
  await expect(verdict(page)).toContainText('This is not a low score.')
  await verdict(page).getByRole('button', { name: 'Try another file' }).click()
  await expect(page.locator('.r-goo__canvas')).toBeAttached()
})

test('a file that is not a video at all is refused on the device', async ({ page }) => {
  let sent = 0
  page.on('request', (r) => r.url().includes('/api/uploads') && sent++)
  await openScore(page)
  await page.locator('input[type=file]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await expect(page.getByRole('alert').filter({ hasText: 'The machine can’t take that file' })).toBeVisible()
  await page.locator('input[type=file]').setInputFiles({ name: 'empty.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(0) })
  await expect(page.getByRole('alert').filter({ hasText: 'That file is empty' })).toBeVisible()
  expect(sent).toBe(0)
})

for (const [want, big1, button] of [
  ['common', 'out of 10', 'Feed it another'],
  ['conflict', 'Too close to call', 'Tell me when it’s decided'],
  ['single', 'Half a verdict', 'Try again'],
] as const) {
  test(`a real upload can end as ${want}`, async ({ page }) => {
    await openScore(page)
    await feed(page, makeVideo({ want, name: want }))
    await expect(big(page)).toContainText(big1)
    await expect(verdict(page).getByRole('button', { name: button }).first()).toBeVisible()
  })
}
