// Run by node, apart from Playwright: makes the fake judges say what a test
// wants. They decide from the file's SHA-256, so this appends an empty MP4 box
// (which every player skips) until the hash gives the wanted verdict. It asks
// the backend's own fake and scoring code, so it cannot drift from them.
//
//   node support/verdict.ts <file.mp4> <rare|common|conflict|single>
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import { fakeReading } from '../../backend/src/scoring/index.ts'
import { fuse } from '../../backend/src/scoring/fuse.ts'

const [file, want] = process.argv.slice(2)
const video = fs.readFileSync(file)

function verdict(sha256: string) {
  const answers = (['gemini', 'twelvelabs'] as const).map((p) => fakeReading(p, sha256)).filter((a) => a !== null)
  const { outcome, scoreX10, receipt } = fuse(answers, null)
  if (outcome === 'scored') return scoreX10! >= 60 ? 'rare' : 'common'
  if (receipt?.agreement === 'single') return 'single'
  return 'conflict'
}

const box = Buffer.alloc(16)
box.writeUInt32BE(16, 0)
box.write('free', 4, 'ascii')

for (let tries = 0; tries < 10_000; tries++) {
  randomBytes(8).copy(box, 8)
  const salted = Buffer.concat([video, box])
  if (verdict(createHash('sha256').update(salted).digest('hex')) === want) {
    fs.writeFileSync(file, salted)
    process.exit(0)
  }
}
throw new Error(`No hash gave "${want}".`)
