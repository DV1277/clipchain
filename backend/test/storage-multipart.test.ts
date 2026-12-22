// The bucket side of uploads in pieces, against a stand-in client. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createS3Storage } from '../src/storage/s3.ts';
import { createLocalStorage } from '../src/storage/local.ts';

const OPTIONS = { endpoint: 'https://example.r2.cloudflarestorage.com', region: 'auto', bucket: 'b', accessKeyId: 'k', secretAccessKey: 's' };
const gone = () => Object.assign(new Error('gone'), { name: 'NoSuchUpload' });

function stub(replies) {
  const sent = [];
  const send = async (command) => {
    sent.push({ name: command.constructor.name, input: command.input });
    const reply = replies[command.constructor.name];
    const value = Array.isArray(reply) ? reply.shift() : reply;
    if (value instanceof Error) throw value;
    return value ?? {};
  };
  return { s3: createS3Storage(OPTIONS, { send }), sent };
}

test('a multipart upload is created, listed across pages and completed', async () => {
  const { s3, sent } = stub({
    CreateMultipartUploadCommand: { UploadId: 'up-1' },
    ListPartsCommand: [
      { Parts: [{ PartNumber: 1, Size: 8, ETag: '"a"' }], IsTruncated: true, NextPartNumberMarker: '1' },
      { Parts: [{ PartNumber: 2, Size: 3, ETag: '"b"' }], IsTruncated: false },
    ],
  });
  assert.deepEqual(await s3.createMultipart({ key: 'clips/x.mp4', contentType: 'video/mp4' }), { uploadId: 'up-1' });
  const parts = await s3.listParts('clips/x.mp4', 'up-1');
  assert.deepEqual(parts, [{ partNumber: 1, size: 8, etag: '"a"' }, { partNumber: 2, size: 3, etag: '"b"' }]);
  await s3.completeMultipart('clips/x.mp4', 'up-1', parts);

  assert.deepEqual(sent[0].input, { Bucket: 'b', Key: 'clips/x.mp4', ContentType: 'video/mp4' });
  assert.equal(sent[2].input.PartNumberMarker, '1');
  assert.deepEqual(sent[3], {
    name: 'CompleteMultipartUploadCommand',
    input: { Bucket: 'b', Key: 'clips/x.mp4', UploadId: 'up-1', MultipartUpload: { Parts: [{ PartNumber: 1, ETag: '"a"' }, { PartNumber: 2, ETag: '"b"' }] } },
  });
});

test('an upload that is gone lists as nothing and aborts quietly', async () => {
  const { s3 } = stub({ ListPartsCommand: gone(), AbortMultipartUploadCommand: gone() });
  assert.equal(await s3.listParts('clips/x.mp4', 'up-1'), null);
  await s3.abortMultipart('clips/x.mp4', 'up-1');
  const failing = stub({ ListPartsCommand: new Error('AccessDenied'), AbortMultipartUploadCommand: new Error('AccessDenied') }).s3;
  await assert.rejects(failing.listParts('clips/x.mp4', 'up-1'), /AccessDenied/);
  await assert.rejects(failing.abortMultipart('clips/x.mp4', 'up-1'), /AccessDenied/);
});

test('part links sign the length, last an hour and add no checksum', async () => {
  const { url } = await createS3Storage(OPTIONS).presignPart({ key: 'clips/x.mp4', uploadId: 'up-1', partNumber: 2, size: 1234, linkSeconds: 3600 });
  const { pathname, searchParams } = new URL(url);
  assert.equal(pathname, '/b/clips/x.mp4');
  assert.deepEqual([searchParams.get('partNumber'), searchParams.get('uploadId'), searchParams.get('X-Amz-Expires')], ['2', 'up-1', '3600']);
  assert.deepEqual(searchParams.get('X-Amz-SignedHeaders').split(';').sort(), ['content-length', 'host']);
  assert.ok(![...searchParams.keys()].some((name) => /checksum|acl/i.test(name)));
});

test('a file the server made is streamed to the bucket with its type and no public access', async (t) => {
  const file = path.join(os.tmpdir(), `clipchain-still-${process.pid}.jpg`);
  fs.writeFileSync(file, 'jpeg');
  t.after(() => fs.rmSync(file, { force: true }));
  let put;
  const s3 = createS3Storage(OPTIONS, {
    send: async (command) => {
      const { Body, ...input } = command.input;
      const chunks = [];
      for await (const chunk of Body) chunks.push(chunk);
      put = { name: command.constructor.name, input, sent: Buffer.concat(chunks).toString() };
      return {};
    },
  });
  await s3.put('stills/x.jpg', file, 'image/jpeg');
  assert.deepEqual(put, { name: 'PutObjectCommand', input: { Bucket: 'b', Key: 'stills/x.jpg', ContentLength: 4, ContentType: 'image/jpeg' }, sent: 'jpeg' });
});

test('local storage keeps parts inside its folder', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'clipchain-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const storage = createLocalStorage({ localObjectsDir: root, publicApiUrl: '' });
  const { uploadId } = await storage.createMultipart();
  for (const id of ['..', '../..', `${uploadId}/..`, '']) {
    await assert.rejects(storage.listParts('x', id), /invalid upload id/);
    await assert.rejects(storage.abortMultipart('x', id), /invalid upload id/);
  }
  for (const n of [0, -1, 1.5, NaN]) await assert.rejects(storage.writePart(uploadId, n, null, 1), /invalid part number/);
  for (const key of ['stills/../x.jpg', 'multipart/x', '/etc/passwd', `clips/${'a'.repeat(36)}.sh`]) {
    await assert.rejects(storage.completeMultipart(key, uploadId, []), /invalid storage key/);
    await assert.rejects(storage.put(key, 'x'), /invalid storage key/);
  }
});
