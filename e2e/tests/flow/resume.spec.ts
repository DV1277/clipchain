// Section 11, "Bad network": lose the signal during an upload, close the app,
// reopen, continue.
import fs from 'node:fs'
import path from 'node:path'
import { devices, type Page, type Route } from '@playwright/test'
import { openScore, pick, tickAndFeed, verdict, waitForVerdict } from '../../support/app.ts'
import { API, STATE, WEB } from '../../support/env.ts'
import { expect, prepare, test as base } from '../../support/fixtures.ts'
import { makeLargeVideo } from '../../support/video.ts'

// Playwright's usual contexts are like private windows, and there WebKit cannot
// keep a video in IndexedDB at all. An ordinary Safari window can, so for WebKit
// these tests use a profile on disk.
const test = base.extend({
  context: async ({ context, browserName, playwright }, use) => {
    if (browserName !== 'webkit') return use(context)
    const profile = fs.mkdtempSync(path.join(STATE, 'safari-'))
    const kept = await playwright.webkit.launchPersistentContext(profile, { ...devices['Desktop Safari'], baseURL: WEB, serviceWorkers: 'block' })
    await prepare(kept, { untouched: true })
    await use(kept)
    await kept.close()
  },
})

// The whole file goes up, so it is large enough to need several 8 MB pieces.
test.use({ untouched: true })

const PART = `${API}/api/uploads/local/**`
const partNumber = (route: Route) => Number(new URL(route.request().url()).pathname.split('/').pop())

async function startUpload(page: Page) {
  await openScore(page)
  // A browser that cannot play the file (WebKit on Linux, for this one) skips
  // the trim screen and says the machine will check it. Both lead to Feed it.
  await pick(page, makeLargeVideo())
  await expect(page.getByRole('heading', { name: /Pick the moment|Got it/ })).toBeVisible()
  await tickAndFeed(page)
}

test('kill the page mid-upload, reopen /score, Resume, and it finishes', async ({ page, context }) => {
  test.slow()
  const sent: number[] = []
  let held = true
  // The first piece gets through. The rest never answer.
  await context.route(PART, async (route) => {
    if (held && partNumber(route) !== 1) return
    sent.push(partNumber(route))
    await route.continue()
  })
  const first = page.waitForResponse((r) => r.url().includes('/parts/1') && r.request().method() === 'PUT')
  await startUpload(page)
  await expect(page.locator('.chew__line')).toContainText(/Uploading [\d.]+ of [\d.]+ MB/)
  expect((await first).ok()).toBe(true)
  // The page saves each finished piece to IndexedDB a moment after its reply.
  // Close it only once that is done (WebKit on Linux can take a while).
  await page.waitForFunction(
    () =>
      new Promise<boolean>((resolve) => {
        const open = indexedDB.open('clipchain')
        open.onerror = () => resolve(false)
        open.onsuccess = () => {
          const db = open.result
          try {
            const read = db.transaction('upload').objectStore('upload').get('queue')
            read.onsuccess = () => {
              db.close()
              resolve((read.result?.state?.job?.done?.length ?? 0) > 0)
            }
            read.onerror = () => {
              db.close()
              resolve(false)
            }
          } catch {
            db.close()
            resolve(false)
          }
        }
      }),
  )
  await page.close()

  held = false
  sent.length = 0
  const again = await context.newPage()
  await again.goto('/score')
  await expect(verdict(again).getByRole('heading', { level: 1 })).toContainText('Half eaten')
  await expect(verdict(again)).toContainText('The upload stopped. Pick up where it left off.')
  await expect(verdict(again)).toContainText(/MB.* sent\./)
  await verdict(again).getByRole('button', { name: 'Resume' }).click()
  await waitForVerdict(again)
  await expect(verdict(again).getByRole('heading', { level: 1 })).not.toContainText('Half eaten')
  expect(sent, 'the piece already held is not sent again').not.toContain(1)
  expect(sent.length).toBeGreaterThan(0)
})

test('lose the signal mid-upload and it carries on when it is back', async ({ page, context }) => {
  test.slow()
  let online = true
  let release = () => {}
  await context.route(PART, async (route) => {
    if (partNumber(route) === 1) return route.continue()
    if (online) await new Promise<void>((resolve) => (release = resolve))
    await (online ? route.continue() : route.abort('internetdisconnected'))
  })
  await startUpload(page)
  await expect(page.locator('.chew__line')).toContainText('Uploading')

  online = false
  await context.setOffline(true)
  release()
  await expect(page.getByText('No signal. It carries on when you’re back.')).toBeVisible()

  await context.unroute(PART)
  await context.setOffline(false)
  await waitForVerdict(page)
})
