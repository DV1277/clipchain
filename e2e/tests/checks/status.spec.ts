// Plan section 11, "Every status": one saved picture per row of the table in
// section 5.4, at a phone's width and a desktop's, and the words on it.
import type { Page, TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { verdict } from '../../support/app.ts'
import { expect, test } from '../../support/fixtures.ts'
import { showHalfUpload, showSample, type SampleName } from '../../support/samples.ts'

// Still pictures: no goo, rain or glitch in motion. A fixed clock and language, so dates read the same anywhere.
test.use({ wallet: false, locale: 'en-US', timezoneId: 'UTC', contextOptions: { reducedMotion: 'reduce' } })

interface Row {
  status: string
  sample: SampleName | null
  big: string
  plain: string
  button: string
}

const ROWS: Row[] = [
  { status: 'scored-bounty', sample: 'scored-rare', big: 'Score 8.0 out of 10. Rare.', plain: 'A rocket landing on its tail. ', button: 'Claim it' },
  {
    status: 'scored-low',
    sample: 'scored-common',
    big: 'Score 1.4 out of 10. Common.',
    plain: 'People film this a lot, so there’s no bounty. Bounties start at 6.0.',
    button: 'Feed it another',
  },
  {
    status: 'review-disagree',
    sample: 'review-conflict',
    big: 'Too close to call',
    plain: 'The two judges disagreed. A person is checking it.',
    button: 'Tell me when it’s decided',
  },
  {
    status: 'review-one-judge',
    sample: 'review-single',
    big: 'Half a verdict',
    plain: 'One judge didn’t answer, and a score needs both. Nothing is wrong with your clip.',
    button: 'Try again',
  },
  {
    status: 'rejected',
    sample: 'rejected',
    big: 'Not this one',
    plain: 'A person checked this clip. It was filmed off a television screen.',
    button: 'Feed it another',
  },
  {
    status: 'duplicate',
    sample: 'duplicate',
    big: 'Seen it before',
    plain: 'Each clip can be scored once. If the first one was yours, it’s in your chain.',
    button: 'Go to your chain',
  },
  { status: 'unscorable', sample: 'unscorable', big: 'Couldn’t read it', plain: 'This is not a low score. ', button: 'Try another file' },
  {
    status: 'error',
    sample: 'error',
    big: 'We broke',
    plain: 'That’s on us. Your clip wasn’t scored and nothing counts against you.',
    button: 'Try again',
  },
  { status: 'awaiting-upload', sample: null, big: 'Half eaten', plain: 'The upload stopped. Pick up where it left off.', button: 'Resume' },
]

const SIZES = [
  { name: 'phone-390', width: 390, height: 844 },
  { name: 'desktop-1440', width: 1440, height: 900 },
]

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForLoadState('networkidle')
  await expect.poll(() => page.evaluate(() => [...document.images].every((i) => i.complete))).toBe(true)
}

// The saved pictures were made on a Mac, and another system draws text
// differently. Until it has pictures of its own, only the comparison is left out.
const SAVED = path.join(import.meta.dirname, '../__screenshots__')
const hasPictures = process.platform === 'darwin' || fs.readdirSync(SAVED).some((f) => f.endsWith(`-${process.platform}.png`))

async function comparePicture(page: Page, name: string, info: TestInfo) {
  const updating = info.config.updateSnapshots === 'all' || info.config.updateSnapshots === 'changed'
  if (!hasPictures && !updating) {
    const why = `Picture not compared: there are no saved pictures for ${process.platform} (see e2e/README.md). Every other check ran.`
    info.annotations.push({ type: 'picture skipped', description: why })
    console.log(`[pictures] ${name}: ${why}`)
    return
  }
  await expect(page).toHaveScreenshot(name, { fullPage: true })
}

for (const [index, row] of ROWS.entries()) {
  for (const size of SIZES) {
    test(`${row.status} at ${size.name}`, async ({ page }, info) => {
      await page.setViewportSize(size)
      if (row.sample) await showSample(page, row.sample, index)
      else await showHalfUpload(page)
      const v = verdict(page)
      await expect(v.getByRole('heading', { level: 1 })).toContainText(row.big)
      await expect(v.locator('.v__plain')).toContainText(row.plain)
      await expect(v.getByRole('button', { name: row.button }).first()).toBeVisible()
      await settle(page)
      // One thing wide of the screen would make the whole page scroll sideways.
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'no sideways scroll').toBeLessThanOrEqual(0)
      await comparePicture(page, `${row.status}-${size.name}.png`, info)
    })
  }
}

// Private windows keep no copy of the video, so there is nothing to resume from.
test('a stopped upload with no copy on this device asks for the clip again', async ({ page }) => {
  await showHalfUpload(page, { keptCopy: false })
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Half eaten')
  await expect(page.getByText('didn’t keep a copy of storm.mp4')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pick it again' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0)
})
