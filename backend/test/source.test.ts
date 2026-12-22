// SOURCE_KEY in shared/flow.ts: the browser and the server must agree on it, so
// it is checked here against bytes worked out by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { fileSourceKey, sourceKey } from '../src/clips/source.ts';
import { createLocalStorage } from '../src/storage/local.ts';
import { createS3Storage } from '../src/storage/s3.ts';

const MiB = 1024 * 1024;
const KEY = 'clips/00000000-0000-4000-8000-000000000000.mp4';
const expected = (size, ...parts) => parts.reduce((hash, part) => hash.update(part), createHash('sha256').update(`clipchain-source-v1:${size}:`)).digest('hex');
// Bytes that differ everywhere, so a window in the wrong place shows.
const pattern = (size) => {
  const bytes = Buffer.alloc(size);
  for (let i = 0; i < size; i += 4) bytes.writeUInt32LE(i, Math.min(i, size - 4));
  return bytes;
};

let root;
let storage;
const put = (bytes) => {
  const file = path.join(root, KEY);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
  return file;
};
const both = async (bytes) => {
  const file = put(bytes);
  const fromStorage = await sourceKey(storage, KEY);
  assert.equal(await fileSourceKey(file), fromStorage);
  return fromStorage;
};
test.before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'clipchain-test-'));
  storage = createLocalStorage({ localObjectsDir: root, publicApiUrl: '' });
});
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('a small file is named by all its bytes', async () => {
  // printf 'clipchain-source-v1:3:abc' | shasum -a 256
  assert.equal(await both(Buffer.from('abc')), '38b4a0759ae25e9ed4bf3a7348610158b84746403437f5c33e3597fe0a6b5cf2');
});

test('a file of exactly 12 MiB is still read whole', async () => {
  const bytes = pattern(12 * MiB);
  assert.equal(await both(bytes), expected(12 * MiB, bytes));
});

test('a larger file is named by its first, middle and last 4 MiB', async () => {
  const size = 13 * MiB + 3; // odd, so the middle is rounded down
  const bytes = pattern(size);
  const middle = 6 * MiB + 512 * 1024 + 1 - 2 * MiB;
  const key = expected(size, bytes.subarray(0, 4 * MiB), bytes.subarray(middle, middle + 4 * MiB), bytes.subarray(size - 4 * MiB));
  assert.equal(await both(bytes), key);

  // A byte between the windows is not looked at; one inside is.
  const gap = Buffer.from(bytes);
  gap[4 * MiB + 1] ^= 1;
  assert.ok(4 * MiB + 1 < middle);
  assert.equal(await both(gap), key);
  for (const at of [0, middle, middle + 4 * MiB - 1, size - 1]) {
    const changed = Buffer.from(bytes);
    changed[at] ^= 1;
    assert.notEqual(await both(changed), key, `byte ${at}`);
  }
});

test('the bucket is asked only for the ranges that are hashed', async () => {
  const size = 20 * MiB;
  const bytes = pattern(size);
  const asked = [];
  const s3 = createS3Storage({ endpoint: 'https://example.test', region: 'auto', bucket: 'b', accessKeyId: 'k', secretAccessKey: 's' }, {
    send: async (command) => {
      if (command.constructor.name === 'HeadObjectCommand') return { ContentLength: size };
      asked.push(command.input.Range);
      const [start, end] = command.input.Range.slice('bytes='.length).split('-').map(Number);
      return { Body: Readable.from([bytes.subarray(start, end + 1)]) };
    },
  });
  assert.equal(await sourceKey(s3, KEY), await both(bytes));
  assert.deepEqual(asked, [`bytes=0-${4 * MiB - 1}`, `bytes=${8 * MiB}-${12 * MiB - 1}`, `bytes=${16 * MiB}-${size - 1}`]);

  const ignoresRange = createS3Storage({ endpoint: 'https://example.test', region: 'auto', bucket: 'b', accessKeyId: 'k', secretAccessKey: 's' },
    { send: async () => ({ Body: Readable.from([Buffer.alloc(100)]) }) });
  await assert.rejects(ignoresRange.readRange(KEY, 0, 10), /more than the range/);
});

test('a file that shrinks while it is read has no name', async () => {
  put(Buffer.from('abc'));
  await assert.rejects(sourceKey({ head: async () => ({ size: 10 }), readRange: storage.readRange }, KEY), /changed/);
});
