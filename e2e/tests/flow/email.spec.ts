// Sign in with a code by email. In development the server prints the code.
import { emailCodes, sheet, verdict, score } from '../../support/app.ts'
import { expect, test } from '../../support/fixtures.ts'
import { makeVideo } from '../../support/video.ts'

test.use({ wallet: false })

test('email code sign-in, a wrong code first, then claim by link', async ({ page }, info) => {
  test.slow()
  await page.addInitScript(() => Reflect.deleteProperty(window, 'VideoEncoder'))
  await score(page, makeVideo({ want: 'rare', name: 'email' }))
  await verdict(page).getByRole('button', { name: 'Claim it' }).click()
  await sheet(page).getByRole('button', { name: 'Email me a code' }).click()

  const before = emailCodes().length
  await sheet(page).getByLabel('Email').fill(`e2e-${info.project.name}-${Date.now()}@example.com`)
  await sheet(page).getByRole('button', { name: 'Send the code' }).click()
  await expect(sheet(page)).toContainText('Code sent. It lasts 5 minutes.')
  await expect.poll(() => emailCodes().length).toBeGreaterThan(before)
  const code = emailCodes().at(-1)!

  const wrong = code === '000000' ? '111111' : '000000'
  const box = sheet(page).getByLabel(/6-digit code/)
  await expect(box).toHaveAttribute('autocomplete', 'one-time-code')
  await box.fill(wrong)
  await expect(sheet(page)).toContainText('That code isn’t right')
  await box.fill(code)

  // Past the passkey offer, if this browser gets one.
  const where = sheet(page).getByRole('heading', { name: 'Where should we send it?' })
  const notNow = sheet(page).getByRole('button', { name: 'Not now' })
  await expect(where.or(notNow)).toBeVisible()
  if (!(await where.isVisible())) await notNow.click()

  // Signed in with no wallet in this browser: the link for a phone, and Phantom.
  await expect(where).toBeVisible()
  await expect(sheet(page).getByRole('img', { name: /QR code/ })).toBeVisible()
  await expect(sheet(page).getByRole('link', { name: /Get Phantom/ })).toBeVisible()
  await expect(sheet(page)).toContainText('Your bounty will wait.')
  await sheet(page).getByRole('button', { name: 'Decide later' }).click()

  const me = await page.evaluate(() => fetch('/api/me').then((r) => r.json()))
  expect(me.user.isTemporary).toBe(false)
  // The clip fed in before signing in came along.
  await page.goto('/chain')
  await expect(page.locator('.cb')).toHaveCount(1)
})
