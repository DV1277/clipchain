// DEVELOPMENT TOOL. A stand-in for the Clipchain API with invented data.
// It scores nothing, pays nothing and never contacts Solana.
//
//   npm run mock-api                      (port 3102, or set PORT)
//   NEXT_PUBLIC_API_URL=http://localhost:3102/api npm run dev
//
// Finished clips for every state:  /clip/<name>, names are the keys of RESULTS.
// In the upload flow, the title picks the result: "duplicate test" gives a
// duplicate, "review" a review, and so on. Anything else is scored 8.7.
// A title that contains a claim error code makes claiming fail with that code.
import http from 'node:http'
import { createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto'

const PORT = Number(process.env.PORT || 3102)
const STAGE_MS = Number(process.env.STAGE_MS || 1200)
const CONFIRM_MS = Number(process.env.CONFIRM_MS || 5000)
const EMPTY_STATS = process.env.EMPTY_STATS === '1'

const config = {
  cluster: 'devnet', payoutMode: 'treasury', programId: null, payoutAddress: null,
  minScore: 6, coefficientSol: 0.001, maxPayoutSol: 0.1, maxClipSeconds: 60,
  maxClipBytes: 100 * 1024 * 1024, retentionDays: 30,
  categories: ['Natural Event', 'Weather', 'Wildlife', 'Astronomical', 'Sports', 'Other'],
}

const model = (provider, over = {}) => ({
  provider,
  model: provider === 'gemini' ? 'mock-gemini' : 'mock-pegasus',
  eventType: 'Violent tornado at close range',
  category: 'Weather', frequencyClass: 'extreme', confidence: 0.82, authenticity: 'original',
  description: 'A wide tornado crosses farmland a short distance from the camera and tears the roof off a barn.',
  evidence: ['0:04 the funnel is in full contact with the ground', '0:11 a barn roof lifts off', '0:15 power lines flash as they fall'],
  ...over,
})
const receipt = (models, agreement, scoreX10, steps) => ({
  scoringVersion: '2.0', models, agreement, category: 'Weather',
  baseline: {
    category: 'Weather',
    commonExample: 'rain, snowfall, fog, or distant lightning with no clear bolt',
    rareExample: 'a tornado or waterspout clearly touching the surface',
    note: 'Each frequency class has a fixed score range. Clips start in the middle of the range and move with how sure the models are and how many things they could point to in the video.',
  },
  steps, scoreX10, score: scoreX10 === null ? null : scoreX10 / 10,
})
const scored = (scoreX10, models, agreement = 'exact') => ({
  status: 'scored', score: scoreX10 / 10,
  receipt: receipt(models, agreement, scoreX10, [
    ...models.map((m) => ({ label: `${m.provider === 'gemini' ? 'Gemini' : 'TwelveLabs'} said`, value: `${m.eventType}: ${m.frequencyClass}, ${Math.round(m.confidence * 100)}% sure, 3 observations` })),
    { label: 'Category', value: 'Weather. The category picks the examples shown for comparison. It does not change the score.' },
    { label: 'Agreement', value: 'Mock step. The real server explains how the two ratings compare.' },
    { label: 'Place in the range', value: 'Start at 50, + 5 because confidence is 80% (75% is neutral), + 10 for at least 3 observations = 65. Mock numbers, shown for length only.' },
    { label: 'Final score', value: (scoreX10 / 10).toFixed(1) },
  ]),
})

const tornado = [model('gemini'), model('twelvelabs', {
  eventType: 'Tornado destroying a barn', confidence: 0.78,
  description: 'A large tornado moves across a field from left to right. Debris circles its base.',
  evidence: ['Rotating debris cloud at ground level', 'The barn breaks apart', 'Loud continuous roar'],
})]
const rain = { frequencyClass: 'common', eventType: 'Rain on a window', confidence: 0.9, description: 'Steady rain runs down a window.', evidence: ['Drops on glass', 'Grey sky', 'No wind damage'] }

const RESULTS = {
  scored: scored(87, tornado),
  adjacent: scored(79, [tornado[0], { ...tornado[1], frequencyClass: 'rare' }], 'adjacent'),
  single: {
    status: 'needs_review',
    message: 'A person needs to review this clip because only one of the two AI models gave an answer.',
    receipt: receipt([model('gemini')], 'single', null, [{ label: 'Agreement', value: 'TwelveLabs did not give an answer, so nothing confirms what Gemini said.' }]),
  },
  low: scored(21, [model('gemini', rain), model('twelvelabs', rain)]),
  demo: { ...scored(87, tornado), demo: true },
  review: {
    status: 'needs_review',
    message: 'A person needs to review this clip because the two AI models disagree about how rare it is.',
    receipt: receipt([tornado[0], model('twelvelabs', { ...rain, eventType: 'Dark rain clouds' })], 'conflict', null, [
      { label: 'Google Gemini rating', value: 'extreme' }, { label: 'TwelveLabs rating', value: 'common' },
      { label: 'Distance between them', value: '3 steps. The limit is 1.' },
    ]),
  },
  rejected: { status: 'rejected', message: 'The footage shows a television screen, not the event itself.' },
  duplicate: { status: 'duplicate', message: 'This clip looks the same as one that has already been submitted.', duplicate: { kind: 'near', similarity: 0.94 } },
  exact: { status: 'duplicate', message: 'This exact file has already been submitted.', duplicate: { kind: 'exact', similarity: 1 } },
  unscorable: { status: 'unscorable', message: 'This file could not be read as a video.' },
  error: { status: 'error', message: 'Something went wrong on our side while processing this clip. Nothing was paid. Please upload it again.' },
}

RESULTS.rejected.receipt = {
  ...RESULTS.review.receipt,
  review: { decision: 'rejected', scoreX10: null, reviewedAt: new Date().toISOString() },
  steps: [...RESULTS.review.receipt.steps, { label: 'Human review', value: 'A person reviewed this clip and declined it. The footage shows a television screen, not the event itself.' }],
}

const CLAIM_ERRORS = {
  not_eligible: 422, wallet_mismatch: 403, bad_signature: 401, challenge_expired: 410,
  already_claimed: 409, rate_limited: 429, daily_cap_reached: 429, payout_unavailable: 503,
}
// Both models run at the same time on the real server.
const STAGES = ['storage', 'fingerprint', 'twelvelabs', 'gemini', 'scoring']
const stagesAt = (n) => Object.fromEntries(STAGES.map((s, i) => [s, i < n ? 'done' : i === n || (n === 2 && i === 3) ? 'running' : 'pending']))

function newClip(id, over = {}) {
  return {
    id, createdAt: new Date().toISOString(), title: null, category: null, location: null, demo: false,
    status: 'awaiting_upload', stages: stagesAt(-1), durationSeconds: null, sha256: null, score: null, receipt: null,
    payout: { eligible: false, lamports: 0, sol: 0, reason: null }, claim: null, duplicate: null, message: null, ...over,
  }
}

function finish(clip, result) {
  Object.assign(clip, { stages: stagesAt(5), durationSeconds: 18.4, sha256: 'ab'.repeat(32) }, result, { demo: clip.demo || !!result.demo })
  const sol = clip.score === null ? 0 : Math.min(clip.score ** 2 * config.coefficientSol, config.maxPayoutSol)
  const paid = clip.status === 'scored' && clip.score >= config.minScore && !clip.demo
  const amount = Number(sol.toFixed(9))
  clip.payout = {
    eligible: paid, sol: paid ? amount : 0, lamports: paid ? Math.round(amount * 1e9) : 0,
    reason: clip.status !== 'scored' ? 'Only scored clips can be paid.'
      : clip.score < config.minScore ? 'Clips need a score of 6.0 or higher to be paid.'
      : clip.demo ? `Demo clips are never paid. With a wallet, this score would earn ${amount} SOL.`
      : `This score earns ${amount} SOL.`,
  }
}

const mockClaim = (clip, status, walletAddress) => ({
  status, signature: 'MOCK-not-a-real-transaction', explorerUrl: 'https://explorer.solana.com/?cluster=devnet',
  walletAddress, lamports: clip.payout.lamports, sol: clip.payout.sol,
  confirmedAt: status === 'confirmed' ? new Date().toISOString() : null,
})

const clips = new Map()
for (const [name, result] of Object.entries(RESULTS)) {
  const clip = newClip(name, { title: `Mock clip: ${name}`, category: 'Weather', location: 'Testville' })
  finish(clip, result)
  clips.set(name, clip)
}
for (const status of ['confirmed', 'failed']) {
  const clip = newClip(status, { title: `Mock clip: payout ${status}`, category: 'Weather' })
  finish(clip, RESULTS.scored)
  clip.claim = mockClaim(clip, status, '11111111111111111111111111111111')
  clips.set(status, clip)
}
{
  // A person scored this clip after the models disagreed.
  const clip = newClip('reviewed', { title: 'Mock clip: reviewed', category: 'Weather' })
  const result = scored(74, RESULTS.review.receipt.models, 'conflict')
  result.receipt.steps = [...RESULTS.review.receipt.steps, { label: 'Human review', value: 'A person reviewed this clip and set the score to 7.4.' }]
  result.receipt.review = { decision: 'approved', scoreX10: 74, reviewedAt: new Date().toISOString() }
  finish(clip, result)
  clips.set('reviewed', clip)
}
clips.set('processing', newClip('processing', { title: 'Mock clip: processing', status: 'processing', stages: stagesAt(2) }))
clips.set('awaiting', newClip('awaiting'))

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
function fromBase58(text) {
  let n = 0n
  for (const c of text) n = n * 58n + BigInt(B58.indexOf(c))
  const hex = n.toString(16)
  const body = Buffer.from(hex.length % 2 ? `0${hex}` : hex, 'hex')
  return Buffer.concat([Buffer.alloc(text.match(/^1*/)[0].length), body])
}
function signatureOk(message, signature, wallet) {
  const key = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), fromBase58(wallet)]), format: 'der', type: 'spki' })
  return verify(null, Buffer.from(message), key, fromBase58(signature))
}

const challenges = new Map()
const fail = (status, code, message) => Object.assign(new Error(message), { status, code })

async function handle(method, path, body) {
  if (path === '/health') return [200, { status: 'ok', cluster: 'devnet', payoutMode: 'treasury', database: 'ok' }]
  if (path === '/config') return [200, config]
  if (path === '/stats') {
    return [200, EMPTY_STATS ? { clipsScored: 0, payoutsConfirmed: 0, solPaid: 0, wallets: 0 } : { clipsScored: 7, payoutsConfirmed: 3, solPaid: 0.2113, wallets: 2 }]
  }
  if (path === '/uploads') {
    const id = randomUUID()
    clips.set(id, newClip(id))
    return [201, { clipId: id, upload: { url: `http://localhost:${PORT}/api/uploads/local/${id}`, method: 'PUT', headers: { 'Content-Type': body.contentType } } }]
  }
  const [, id, action] = path.match(/^\/clips\/([^/]+)(\/process)?$/) ?? []
  if (id) {
    const clip = clips.get(id)
    if (!clip) throw fail(404, 'not_found', 'There is no clip with that id.')
    if (!action) return [200, clip]
    const code = ['upload_missing', 'already_submitted', 'daily_limit_reached'].find((c) => body.title.includes(c))
    if (code) throw fail(code === 'daily_limit_reached' ? 429 : 409, code, `Mock ${code}.`)
    if (body.walletAddress === undefined) throw fail(400, 'invalid_request', 'walletAddress is required. Send null to try a clip without a wallet.')
    if (body.rightsConfirmed !== true) throw fail(400, 'invalid_request', 'Confirm that you have the rights to this clip.')
    Object.assign(clip, { title: body.title, category: body.category, location: body.location, demo: body.walletAddress === null, status: 'processing', wallet: body.walletAddress })
    STAGES.forEach((_, i) => setTimeout(() => { clip.stages = stagesAt(i) }, i * STAGE_MS))
    const key = Object.keys(RESULTS).find((k) => clip.title.toLowerCase().includes(k)) ?? 'scored'
    setTimeout(() => finish(clip, RESULTS[key]), STAGES.length * STAGE_MS)
    return [202, clip]
  }
  if (path === '/claims/challenge' || path === '/claims') {
    const clip = clips.get(body.clipId)
    const code = Object.keys(CLAIM_ERRORS).find((c) => clip.title.includes(c))
    if (code) throw fail(CLAIM_ERRORS[code], code, `Mock ${code}`)
    if (path === '/claims/challenge') {
      const nonce = randomBytes(24).toString('hex')
      const message = `Clipchain bounty claim\n\nClip: ${clip.id}\nAmount: ${clip.payout.sol} SOL\nWallet: ${body.walletAddress}\nNetwork: devnet\nNonce: ${nonce}`
      challenges.set(nonce, message)
      return [200, { nonce, message, expiresAt: new Date(Date.now() + 300_000).toISOString() }]
    }
    if (!signatureOk(challenges.get(body.nonce) ?? '', body.signature, body.walletAddress)) throw fail(401, 'bad_signature', 'The signature does not match this claim.')
    clip.claim = mockClaim(clip, 'pending', body.walletAddress)
    // Like the real server, hold the answer until the transfer is confirmed.
    await new Promise((r) => setTimeout(r, CONFIRM_MS))
    // "payout fails" in the title fails the first attempt, so the retry can be tried.
    const failNow = clip.title.includes('payout fails') && !clip.failedOnce
    clip.failedOnce ||= failNow
    clip.claim = mockClaim(clip, failNow ? 'failed' : 'confirmed', body.walletAddress)
    return [200, { claim: clip.claim }]
  }
  if (path === '/feedback') {
    console.log('[mock] feedback', body)
    return [201, { ok: true }]
  }
  throw fail(404, 'not_found', `No mock for ${method} ${path}`)
}

http.createServer(async (req, res) => {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Content-Type': 'application/json' }
  const send = (status, data) => res.writeHead(status, headers).end(JSON.stringify(data))
  if (req.method === 'OPTIONS') return send(204)
  const path = new URL(req.url, 'http://mock').pathname.replace(/^\/api/, '')
  if (req.method === 'PUT') {
    req.resume()
    return req.on('end', () => send(200, { ok: true }))
  }
  let raw = ''
  for await (const chunk of req) raw += chunk
  try {
    send(...await handle(req.method, path, raw ? JSON.parse(raw) : {}))
  } catch (err) {
    send(err.status ?? 500, { error: { code: err.code ?? 'mock_bug', message: err.message } })
  }
}).listen(PORT, () => console.log(`Mock Clipchain API (development only) on http://localhost:${PORT}/api`))
