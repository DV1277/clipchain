// Plan section 11, "Accessibility: axe clean": every page, every step of /score
// and every sheet, at a phone's width and a desktop's.
import type { Page } from '@playwright/test'
import { chooseTestWallet, clipIdOf, openScore, pickAndOpenTrim, sheet, tickAndFeed, verdict, waitForVerdict } from '../../support/app.ts'
import { checkAxe } from '../../support/axe.ts'
import { expect, test } from '../../support/fixtures.ts'
import { showHalfUpload, showSample, type SampleName } from '../../support/samples.ts'
import { makeVideo } from '../../support/video.ts'

const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1440, height: 900 },
]

const PAGES = [
  ['/', 'landing'],
  ['/scoring', 'scoring'],
  ['/accuracy', 'accuracy'],
  ['/privacy', 'privacy'],
  ['/terms', 'terms'],
  ['/lab', 'lab'],
  ['/offline', 'offline'],
  ['/score', 'score: pick'],
  ['/chain', 'chain, signed out'],
  ['/you', 'you, signed out'],
  ['/claim/AAAAAAAAAAAAAAAAAAAAAA', 'claim link, used up'],
  ['/clip/00000000-0000-4000-8000-000000000404', 'clip, no such block'],
] as const

/** Scrolls through, so that everything which arrives on scroll has arrived. */
async function seeAll(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 0.7) {
      scrollTo(0, y)
      await new Promise((r) => setTimeout(r, 120))
    }
    scrollTo(0, 0)
  })
}

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: { width: size.width, height: size.height } })

    for (const [path, name] of PAGES) {
      test(name, async ({ page }, info) => {
        await page.goto(path)
        await page.waitForLoadState('networkidle')
        if (name === 'landing' || name === 'lab') await seeAll(page)
        if (name === 'chain, signed out') {
          await expect(sheet(page)).toBeVisible()
          await checkAxe(page, info, `${size.name}: sign-in sheet`)
          await sheet(page).getByRole('button', { name: 'Close' }).click()
          await expect(sheet(page)).toBeHidden()
        }
        // The lab shows whole screens (admin, Watch) shrunk inside its own page,
        // each with its own main landmark and zoomed-down buttons, and stacks
        // states under headings of its own. Those are checked on their real pages.
        const lab = name === 'lab' ? { exclude: ['.adlab', '.adm-small', '.wlab__frame'], skipRules: ['heading-order', 'landmark-no-duplicate-main', 'landmark-unique'] } : {}
        await checkAxe(page, info, `${size.name}: ${name}`, lab)
      })
    }

    test('each step of /score, the claim sheet, your chain and you', async ({ page }, info) => {
      test.slow()
      const at = (screen: string, options?: { skipRules: string[] }) => checkAxe(page, info, `${size.name}: ${screen}`, options)

      await openScore(page)
      await pickAndOpenTrim(page, makeVideo({ seconds: 8, name: 'axe' }))
      await at('score: trim')
      await page.getByRole('button', { name: 'Feed it', exact: true }).click()
      await expect(page.getByText('Tick this first')).toBeVisible()
      await at('score: trim, tick asked for')

      await page.evaluate(() => Reflect.deleteProperty(window, 'VideoEncoder'))
      await page.getByRole('button', { name: 'Pick a different clip' }).click()
      await pickAndOpenTrim(page, makeVideo({ want: 'rare', name: 'axe-rare' }))
      await tickAndFeed(page)
      // Checked once the upload is done: the heading changes from Swallowing to
      // Chewing, and a check that straddles the change sees no heading at all.
      await expect(page.locator('.chew__title')).toHaveText('Chewing')
      await at('score: chewing')
      await waitForVerdict(page)
      await at('score: verdict')
      await verdict(page).locator('summary').first().click()
      await verdict(page).getByText('Technical details').click()
      await at('score: verdict with "why" open')
      const id = clipIdOf(page)!

      await verdict(page).getByRole('button', { name: 'Claim it' }).click()
      await expect(sheet(page).getByRole('button', { name: /Clipchain Test Wallet/ })).toBeVisible()
      await at('claim sheet: sign in')
      await sheet(page).getByRole('button', { name: 'Email me a code' }).click()
      await at('claim sheet: email')
      await sheet(page).getByRole('button', { name: 'Other ways to sign in' }).click()
      await chooseTestWallet(page)
      const offer = sheet(page).getByRole('button', { name: 'Add a passkey' })
      await expect(offer.or(sheet(page).getByRole('button', { name: 'Send it' }))).toBeVisible()
      if (await offer.isVisible()) {
        await at('claim sheet: passkey offer')
        await sheet(page).getByRole('button', { name: 'Not now' }).click()
      }
      await expect(sheet(page).getByRole('button', { name: 'Send it' })).toBeVisible()
      await at('claim sheet: send')
      await sheet(page).getByRole('button', { name: 'Send it' }).press('Enter')
      await expect(sheet(page).getByRole('button', { name: 'Sent' })).toBeVisible({ timeout: 30_000 })
      await at('claim sheet: sent')
      await sheet(page).getByRole('button', { name: 'Close' }).click()

      await page.goto(`/clip/${id}`)
      await expect(verdict(page)).toContainText('Claimed')
      await at('clip: claimed, as its owner')

      await page.goto('/chain')
      await expect(page.locator('.cb')).toHaveCount(1)
      await at('chain')
      await page.getByRole('button', { name: /rename or delete/i }).click()
      // The menu hangs off the end of the body, as menus do, outside every landmark.
      await at('chain: block menu', { skipRules: ['region'] })
      await page.getByRole('menuitem', { name: 'Rename' }).click()
      await expect(sheet(page)).toBeVisible()
      await at('chain: rename sheet')
      await sheet(page).getByRole('button', { name: 'Cancel' }).click()
      await expect(sheet(page)).toBeHidden()
      await page.getByRole('button', { name: /rename or delete/i }).click()
      await page.getByRole('menuitem', { name: 'Delete' }).click()
      await expect(sheet(page)).toBeVisible()
      await at('chain: delete sheet')

      await page.goto('/you')
      await expect(page.getByRole('heading', { name: 'Wallets' })).toBeVisible()
      await at('you')
      await page.getByRole('button', { name: 'Delete account' }).click()
      await at('you: delete account open')
    })

    test('every way a clip can end', async ({ page }, info) => {
      test.slow()
      const samples: SampleName[] = [
        'scored-rare', 'scored-common', 'scored-uncommon', 'scored-extreme', 'scored-once', 'scored-paid',
        'review-conflict', 'review-single', 'rejected', 'duplicate', 'unscorable', 'error',
      ]
      for (const [index, sample] of samples.entries()) {
        await showSample(page, sample, index)
        await expect(verdict(page)).toBeVisible()
        await checkAxe(page, info, `${size.name}: verdict ${sample}`)
      }
      await showHalfUpload(page)
      await expect(verdict(page)).toBeVisible()
      await checkAxe(page, info, `${size.name}: verdict awaiting-upload`)
    })
  })
}

test.describe('200% text', () => {
  // Section 6.9: the page works at 200% text size. 640px at 2x is a 1280px window zoomed to 200%.
  test.use({ viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 })
  for (const path of ['/', '/score', '/scoring', '/accuracy', '/privacy', '/terms', '/chain', '/you']) {
    test(`${path} does not scroll sideways at 200%`, async ({ page }) => {
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    })
  }
})
