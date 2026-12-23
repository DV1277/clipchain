// Plan section 8, "Limits checked on every change", on a mid-range phone on 4G:
// a 390px screen, the processor slowed four times, 150 ms each way and 1.6 Mbit/s
// down (Lighthouse's mobile settings). Script is what crosses the network,
// compressed. Timings on a busy computer are higher than the truth: read them
// with that in mind.
import { expect, test, type Browser, type CDPSession } from '@playwright/test'
import { WEB } from '../../support/env.ts'

const RUNS = 3
const CPU = Number(process.env.E2E_CPU_SLOWDOWN ?? 4)

interface Result {
  lcpMs: number
  lcpOn: string
  cls: number
  /** Bytes of script, without the 3D, asked for before the 3D was. */
  firstScript: number
  /** All script without the 3D, a few seconds after load. */
  otherScript: number
  threeScript: number
}

async function measure(browser: Browser, path: string): Promise<Result> {
  const context = await browser.newContext({ baseURL: WEB, viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: 'block' })
  const page = await context.newPage()
  const cdp: CDPSession = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6e6 / 8) * 0.9, uploadThroughput: (750e3 / 8) * 0.9 })
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU })

  const scripts = new Map<string, { bytes: number; order: number }>()
  const asked = new Map<string, number>()
  let order = 0
  cdp.on('Network.requestWillBeSent', (e) => {
    if (e.type === 'Script') asked.set(e.requestId, order++)
  })
  cdp.on('Network.loadingFinished', (e) => {
    const at = asked.get(e.requestId)
    if (at !== undefined) scripts.set(e.requestId, { bytes: e.encodedDataLength, order: at })
  })

  await page.addInitScript(() => {
    const m = ((window as never as { m: { lcp: number; on: string; cls: number } }).m = { lcp: 0, on: '', cls: 0 })
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & { element?: Element })[]) {
        m.lcp = e.startTime
        m.on = e.element ? `${e.element.tagName.toLowerCase()}.${String(e.element.className).split(' ')[0]}` : ''
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true })
    // Layout shift, worst five-second window of shifts less than a second apart.
    let window_ = 0
    let first = 0
    let last = 0
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
        if (e.hadRecentInput) continue
        if (e.startTime - last > 1000 || e.startTime - first > 5000) [window_, first] = [0, e.startTime]
        window_ += e.value
        last = e.startTime
        m.cls = Math.max(m.cls, window_)
      }
    }).observe({ type: 'layout-shift', buffered: true })
  })

  await page.goto(path, { waitUntil: 'load', timeout: 90_000 })
  await page.waitForLoadState('networkidle', { timeout: 90_000 })
  // What waits for an idle moment, and a touch of the page, which wakes the goo.
  await page.waitForTimeout(3000)
  const seen = await page.evaluate(() => (window as never as { m: { lcp: number; on: string; cls: number } }).m)
  await page.evaluate(() => scrollTo(0, innerHeight))
  await page.waitForTimeout(4000)
  await page.waitForLoadState('networkidle', { timeout: 90_000 })

  let threeFrom = Infinity
  const three = new Set<string>()
  for (const [id, s] of scripts) {
    const { body } = await cdp.send('Network.getResponseBody', { requestId: id }).catch(() => ({ body: '' }))
    if (body.includes('WebGLRenderer')) {
      three.add(id)
      threeFrom = Math.min(threeFrom, s.order)
    }
  }
  const sum = (keep: (id: string, order: number) => boolean) => [...scripts].reduce((n, [id, s]) => n + (keep(id, s.order) ? s.bytes : 0), 0)
  await context.close()
  return {
    lcpMs: seen.lcp,
    lcpOn: seen.on,
    cls: seen.cls,
    firstScript: sum((id, o) => !three.has(id) && o < threeFrom),
    otherScript: sum((id) => !three.has(id)),
    threeScript: sum((id) => three.has(id)),
  }
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
const kb = (bytes: number) => Math.round(bytes / 1024)

// Plan: landing under 120 KB before the 3D loads; app pages under 200 KB.
// `slowPaint` and `heavy` are limits known to be missed, with the reason.
const PAGES = [
  {
    path: '/',
    name: 'landing',
    scriptKb: 120,
    slowPaint: null,
    heavy: 'Next and React alone are more than the 120 KB allowed (OVERHAUL.md, Phase 7).',
  },
  {
    path: '/score',
    name: 'score',
    scriptKb: 200,
    slowPaint: null,
    heavy: 'About 215 KB, 15 over.',
  },
]

for (const target of PAGES) {
  test.describe(target.name, () => {
    let result: Result

    test.beforeAll(async ({ browser }) => {
      test.setTimeout(600_000)
      const runs: Result[] = []
      for (let i = 0; i < RUNS; i++) runs.push(await measure(browser, target.path))
      result = {
        lcpMs: median(runs.map((r) => r.lcpMs)),
        lcpOn: runs[0].lcpOn,
        cls: median(runs.map((r) => r.cls)),
        firstScript: median(runs.map((r) => r.firstScript)),
        otherScript: median(runs.map((r) => r.otherScript)),
        threeScript: median(runs.map((r) => r.threeScript)),
      }
      console.log(
        `[speed] ${target.path} (CPU x${CPU}, median of ${RUNS}): largest paint ${Math.round(result.lcpMs)} ms on ${result.lcpOn} ` +
          `(runs ${runs.map((r) => Math.round(r.lcpMs)).join(', ')}), layout shift ${result.cls.toFixed(3)}, ` +
          `script before 3D ${kb(result.firstScript)} KB, without 3D ${kb(result.otherScript)} KB, 3D ${kb(result.threeScript)} KB`,
      )
    })

    test('largest paint within 2 s', () => {
      test.fail(target.slowPaint !== null, target.slowPaint ?? '')
      expect(Math.round(result.lcpMs)).toBeLessThanOrEqual(2000)
    })

    test('layout shift under 0.05', () => {
      expect(result.cls).toBeLessThan(0.05)
    })

    test(`script under ${target.scriptKb} KB`, () => {
      test.fail(target.heavy !== null, target.heavy ?? '')
      expect(kb(result.firstScript)).toBeLessThan(target.scriptKb)
    })

    test('3D under 250 KB', () => {
      expect(kb(result.threeScript)).toBeLessThan(250)
    })
  })
}
