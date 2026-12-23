// The things a person does, so the tests read like the plan.
import { expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import { API_LOG } from './env.ts'

export async function openScore(page: Page) {
  await page.goto('/score')
  await pickerReady(page)
}

/** The goo arrives after the page and replaces the file input, so wait for it. */
export async function pickerReady(page: Page) {
  await expect(page.locator('.r-goo__canvas')).toBeAttached()
}

export async function pick(page: Page, file: string) {
  await page.locator('input[type=file]').setInputFiles(file)
}

export async function pickAndOpenTrim(page: Page, file: string) {
  await pick(page, file)
  await expect(page.getByRole('heading', { name: 'Pick the moment' })).toBeVisible()
}

export const tickBox = (page: Page) => page.getByRole('checkbox')
export const feedButton = (page: Page) => page.getByRole('button', { name: 'Feed it', exact: true })

export async function tickAndFeed(page: Page) {
  await tickBox(page).click()
  await feedButton(page).click()
}

/**
 * The verdict on screen. With the fake judges this takes seconds, most of them
 * the browser making its small copy, so the wait is long for a busy machine.
 */
export const verdict = (page: Page) => page.locator('article.v')

export async function waitForVerdict(page: Page) {
  await expect(verdict(page)).toBeVisible({ timeout: 150_000 })
  // Fail here, not two steps later, when the server could not score it at all.
  await expect(verdict(page).getByRole('heading', { level: 1 }), 'the server scored the clip (.api.log says why not)').not.toContainText('We broke')
  return verdict(page)
}

export async function score(page: Page, file: string) {
  await openScore(page)
  await pickAndOpenTrim(page, file)
  await tickAndFeed(page)
  return waitForVerdict(page)
}

export const clipIdOf = (page: Page) => {
  const url = new URL(page.url())
  return url.searchParams.get('clip') ?? url.pathname.split('/clip/')[1]
}

export const sheet = (page: Page) => page.getByRole('dialog')

export const walletButton = (page: Page) => sheet(page).getByRole('button', { name: /Clipchain Test Wallet/ })

/** In an open sign-in or claim sheet. */
export async function chooseTestWallet(page: Page) {
  await walletButton(page).click()
}

/**
 * Waits for the sign-in sheet to go, turning down the passkey offer on the way
 * where the browser can keep one. While a sheet is open the page behind it is
 * hidden from the tests too, so nothing there proves the sign-in has landed.
 */
export async function finishSignIn(page: Page) {
  const notNow = sheet(page).getByRole('button', { name: 'Not now' })
  await expect(async () => {
    if (await notNow.isVisible().catch(() => false)) await notNow.click()
    await expect(sheet(page)).toBeHidden({ timeout: 500 })
  }).toPass({ timeout: 30_000 })
}

export async function signInFromHeader(page: Page) {
  await page.getByRole('banner').getByRole('button', { name: 'Sign in' }).click()
  await chooseTestWallet(page)
  await finishSignIn(page)
  await expect(page.getByRole('banner').getByRole('button', { name: 'Sign in' })).toBeHidden()
}

/** Server-side sign-in codes printed so far (development only). */
export function emailCodes(): string[] {
  const text = fs.existsSync(API_LOG) ? fs.readFileSync(API_LOG, 'utf8') : ''
  return [...text.matchAll(/development sign-in code: (\d{6})/g)].map((m) => m[1])
}
