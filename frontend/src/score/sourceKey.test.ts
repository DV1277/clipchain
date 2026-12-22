// npm test. The expected values were worked out separately with Python's hashlib.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sourceKey } from './sourceKey.ts'

const MiB = 1024 * 1024
const data = (length: number) => new Blob([Uint8Array.from({ length }, (_, i) => i % 251)])

test('a small file is hashed whole, after the prefix and its size', async () => {
  assert.equal(await sourceKey(new Blob(['abc'])), '38b4a0759ae25e9ed4bf3a7348610158b84746403437f5c33e3597fe0a6b5cf2')
})

test('12 MiB is still hashed whole', async () => {
  assert.equal(await sourceKey(data(12 * MiB)), 'a6a210ab5c11dde42dc220c0b3aa56c28bb93b2a1fddd5399fa279dd66c20ea5')
})

test('a larger file is hashed from its first, middle and last 4 MiB', async () => {
  assert.equal(await sourceKey(data(13 * MiB + 7)), '3e3ccbeaf4bdc53f1ef62b6ae2f2034aa682c23ed97611ce2e41f3df0ceb56bc')
})
