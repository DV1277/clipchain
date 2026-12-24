// axe-core, WCAG 2.2 AA (plan section 6.9). Violations are collected per screen
// and reported together, so one run lists all of them.
import AxeBuilder from '@axe-core/playwright'
import type { Page, TestInfo } from '@playwright/test'
import { expect } from '@playwright/test'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']

export async function checkAxe(page: Page, info: TestInfo, screen: string, { skipRules = [] as string[], exclude = [] as string[] } = {}) {
  // Entrances finished, so colours are measured as they end up. Two frames
  // first, so a transition that was just asked for (a menu opening) has started
  // and is counted below.
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  // Not for ever: an animation tied to the scroll position never finishes.
  await page.evaluate(() =>
    Promise.race([
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
          .map((a) => a.finished.catch(() => {})),
      ),
      new Promise((done) => setTimeout(done, 3000)),
    ]),
  )
  // Left out: the faint code rain drawn inside the landing page's phone pictures.
  // It is decoration, hidden from screen readers, and carries nothing to read.
  let builder = new AxeBuilder({ page }).withTags(TAGS).exclude('.l-rain').disableRules(skipRules)
  for (const selector of exclude) builder = builder.exclude(selector)
  const { violations } = await builder.analyze()
  const found = violations.map((v) => ({
    rule: v.id,
    impact: v.impact,
    help: v.help,
    count: v.nodes.length,
    where: v.nodes.slice(0, 5).map((n) => `${n.target.join(' ')} :: ${n.failureSummary?.split('\n').slice(1).join(' ').trim()}`),
  }))
  await info.attach(`axe ${screen}`, { body: JSON.stringify(found, null, 2), contentType: 'application/json' })
  for (const v of found) console.log(`[axe] ${screen} | ${v.impact} ${v.rule} x${v.count} | ${v.help} | ${v.where[0]}`)
  // When axe finds no main heading, say what the page held at that moment: a
  // heading can be present but hidden by a dialog, or the screen can have moved on.
  if (found.some((v) => v.rule === 'page-has-heading-one')) {
    const state = await page.evaluate(() => ({
      url: location.pathname + location.search,
      h1: [...document.querySelectorAll('h1')].map((h) => ({
        text: (h.textContent ?? '').trim().slice(0, 40),
        hiddenBy: h.closest('[aria-hidden="true"], [inert]')?.outerHTML.slice(0, 120) ?? null,
        display: getComputedStyle(h).display,
        visibility: getComputedStyle(h).visibility,
      })),
      dialogs: [...document.querySelectorAll('[role="dialog"], dialog[open]')].map((d) => d.getAttribute('aria-label') ?? d.textContent?.trim().slice(0, 40)),
    }))
    console.log(`[axe] ${screen} | page state: ${JSON.stringify(state)}`)
  }
  expect.soft(found.map((v) => `${v.rule} x${v.count}`), `axe violations on ${screen}`).toEqual([])
}
