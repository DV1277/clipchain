import path from 'node:path'
import { defineConfig, devices } from '@playwright/test'
import { API, apiEnv, ROOT, WEB, webEnv } from './support/env.ts'

// E2E_SKIP_BUILD=1 reuses the last build of the website, to save a minute while writing tests.
const build = process.env.E2E_SKIP_BUILD ? '' : 'npm run build && '

const desktop = (name: string) => devices[name]

// Headless Chromium draws WebGL on the processor, which starves everything else
// while the goo moves. On a Mac this gives it the graphics chip, as a real
// browser has.
const chrome = {
  ...desktop('Desktop Chrome'),
  launchOptions: { args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [] },
}

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  // Each system draws text its own way, so each has its own saved pictures: the
  // ones made on a Mac have no suffix, the others end in -linux or -win32.
  snapshotPathTemplate: `{testDir}/__screenshots__/{arg}${process.platform === 'darwin' ? '' : '-{platform}'}{ext}`,
  // One database and one console to read email codes from, so one test at a time.
  workers: 1,
  timeout: 240_000,
  // A test that fails and then passes is listed as flaky, not hidden.
  retries: 1,
  expect: { timeout: 20_000, toHaveScreenshot: { animations: 'disabled', maxDiffPixelRatio: 0.01 } },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: WEB, serviceWorkers: 'block', trace: 'retain-on-failure', screenshot: 'only-on-failure', actionTimeout: 60_000 },
  projects: [
    { name: 'chromium', testMatch: /flow\/.*\.spec\.ts/, use: chrome },
    { name: 'firefox', testMatch: /flow\/.*\.spec\.ts/, use: desktop('Desktop Firefox') },
    { name: 'webkit', testMatch: /flow\/.*\.spec\.ts/, use: desktop('Desktop Safari') },
    { name: 'checks', testMatch: /checks\/.*\.spec\.ts/, use: chrome },
    // Last, so that nothing else competes for the machine while it times pages.
    { name: 'speed', testMatch: /speed\/.*\.spec\.ts/, use: desktop('Desktop Chrome'), dependencies: [] },
  ],
  webServer: [
    {
      command: `"${process.execPath}" server/api.ts`,
      url: `${API}/api/config`,
      env: apiEnv,
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
      stdout: 'ignore',
    },
    {
      // exec, so that the signal at the end reaches Next itself.
      command: `${build}VERCEL=1 exec node_modules/.bin/next start -p 3921`,
      cwd: path.join(ROOT, 'frontend'),
      url: `${WEB}/score`,
      env: webEnv,
      reuseExistingServer: false,
      timeout: 600_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      stdout: 'ignore',
    },
  ],
})
