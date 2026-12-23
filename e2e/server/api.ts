// The real API (backend/src/index.ts), with its local folders moved into the
// run's temp folder and its console copied to a file the tests read.
import { execFile, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { format } from 'node:util'

const state = process.env.E2E_STATE_DIR
if (!state) throw new Error('E2E_STATE_DIR is not set: start this through Playwright.')
const log = path.join(state, 'api.log')

for (const name of ['log', 'warn', 'error'] as const) {
  const write = console[name].bind(console)
  console[name] = (...args: unknown[]) => {
    fs.appendFileSync(log, `${format(...args)}\n`)
    write(...args)
  }
}

// The config is one object, so changing it here changes it for the server. These
// two folders have no setting of their own.
const { default: config } = await import('../../backend/src/config.ts')
config.localObjectsDir = path.join(state, 'objects')
config.watch.localPublicDir = path.join(state, 'public')
config.tmpDir = path.join(state, 'tmp')

process.on('exit', () => {
  try {
    fs.copyFileSync(log, path.join(import.meta.dirname, '../.api.log'))
  } catch {}
  fs.rmSync(state, { recursive: true, force: true })
})

// On an Apple chip the bundled ffprobe is an Intel program run under Rosetta.
// A cold start (the first after installing, or after a busy machine has pushed
// it out of memory) can take a minute: longer than the server gives it. So it is
// started once before the server, and then kept warm.
const require = createRequire(new URL('../../backend/package.json', import.meta.url))
const binaries: string[] = [require('ffmpeg-static'), require('ffprobe-static').path]
for (const binary of binaries) execFileSync(binary, ['-version'], { stdio: 'ignore' })
setInterval(() => binaries.forEach((binary) => execFile(binary, ['-version'], () => {})), 10_000).unref()

await import('../../backend/src/index.ts')
