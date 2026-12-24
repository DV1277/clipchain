import fs from 'fs';
import path from 'path';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { pipeline } from 'stream/promises';
import { limitBytes } from './limit.ts';

// preserved/ holds copies of the others, kept for child safety (watch/preserve.ts).
const KEY_PATTERN = /^(preserved\/)?(clips\/[0-9a-f-]{36}\.(mp4|mov|webm)|stills\/[0-9a-f-]{36}\.jpg|watch\/[0-9a-f-]{36}\.(mp4|jpg))$/;
const UPLOAD_ID_PATTERN = /^[0-9a-f]{32}$/;

// Development storage. Uploads go through PUT /api/uploads/local/:clipId, or
// in pieces through PUT /api/uploads/local/:clipId/parts/:partNumber.
function createLocalStorage({ localObjectsDir, publicApiUrl }) {
  // Part links are signed like the bucket's, so they expire and cannot be made
  // up. A restart changes the secret: ask /parts for fresh links.
  const secret = randomBytes(32);
  const sign = (clipId, uploadId, partNumber, expires) => createHmac('sha256', secret)
    .update(`${clipId}/${uploadId}/${partNumber}/${expires}`).digest('hex');

  const uploadDir = (uploadId) => {
    if (!UPLOAD_ID_PATTERN.test(uploadId)) throw new Error('invalid upload id');
    return path.join(localObjectsDir, 'multipart', uploadId);
  };
  const partPath = (uploadId, partNumber) => {
    if (!Number.isSafeInteger(partNumber) || partNumber < 1) throw new Error('invalid part number');
    return path.join(uploadDir(uploadId), String(partNumber));
  };

  const pathFor = (key) => {
    // Keys are made by the server. This check is here so that a future bug
    // cannot turn one into a path outside the folder.
    if (!KEY_PATTERN.test(key)) throw new Error('invalid storage key');
    return path.join(localObjectsDir, key);
  };

  return {
    kind: 'local',

    async presignPut({ clipId, contentType }) {
      return {
        url: `${publicApiUrl}/api/uploads/local/${clipId}`,
        method: 'PUT',
        headers: { 'Content-Type': contentType },
      };
    },

    async presignGet(key) {
      return { path: pathFor(key) };
    },

    // Writes to a side file first, so a broken upload never looks complete.
    async write(key, stream, maxBytes) {
      const target = pathFor(key);
      const partial = `${target}.${randomUUID()}.part`;
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      try {
        await pipeline(stream, limitBytes(maxBytes), fs.createWriteStream(partial));
        await fs.promises.rename(partial, target);
      } finally {
        await fs.promises.rm(partial, { force: true });
      }
    },

    // Stores a file the server made itself: a still frame or a trimmed video.
    async put(key, filePath, _contentType?: string) {
      const target = pathFor(key);
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await fs.promises.copyFile(filePath, target);
    },

    async copy(from, to) {
      const target = pathFor(to);
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await fs.promises.copyFile(pathFor(from), target);
    },

    async createMultipart() {
      const uploadId = randomBytes(16).toString('hex');
      await fs.promises.mkdir(uploadDir(uploadId), { recursive: true });
      return { uploadId };
    },

    async presignPart({ clipId, uploadId, partNumber, expiresAt }) {
      const expires = expiresAt.getTime();
      const signature = sign(clipId, uploadId, partNumber, expires);
      return {
        url: `${publicApiUrl}/api/uploads/local/${clipId}/parts/${partNumber}?expires=${expires}&signature=${signature}`,
      };
    },

    verifyPartLink({ clipId, uploadId, partNumber, expires, signature, now }) {
      if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature)) return false;
      if (!(Number(expires) > now.getTime())) return false;
      return timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(sign(clipId, uploadId, partNumber, Number(expires)), 'hex'));
    },

    // The folder is not created here: a part that arrives after the upload was
    // completed or aborted must not bring it back.
    async writePart(uploadId, partNumber, stream, size) {
      const target = partPath(uploadId, partNumber);
      const partial = `${target}.${randomUUID()}.part`;
      try {
        await pipeline(stream, limitBytes(size), fs.createWriteStream(partial));
        // A broken connection leaves a short file, which is not a part.
        if ((await fs.promises.stat(partial)).size !== size) throw Object.assign(new Error('the part is incomplete'), { code: 'incomplete' });
        await fs.promises.rename(partial, target);
      } finally {
        await fs.promises.rm(partial, { force: true });
      }
    },

    // null when there is no such upload, like the bucket.
    async listParts(_key, uploadId) {
      try {
        const names = await fs.promises.readdir(uploadDir(uploadId));
        const numbers = names.filter((name) => /^\d+$/.test(name)).map(Number).sort((a, b) => a - b);
        return await Promise.all(numbers.map(async (partNumber) => ({
          partNumber, size: (await fs.promises.stat(partPath(uploadId, partNumber))).size, etag: null,
        })));
      } catch (err) {
        // Gone, possibly while it was being listed: completed or aborted.
        if (err.code === 'ENOENT') return null;
        throw err;
      }
    },

    async completeMultipart(key, uploadId, parts) {
      const target = pathFor(key);
      const partial = `${target}.${randomUUID()}.part`;
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      try {
        const out = fs.createWriteStream(partial);
        await pipeline(async function* assemble() {
          for (const { partNumber } of parts) yield* fs.createReadStream(partPath(uploadId, partNumber));
        }, out);
        await fs.promises.rename(partial, target);
      } finally {
        await fs.promises.rm(partial, { force: true });
      }
      await fs.promises.rm(uploadDir(uploadId), { recursive: true, force: true });
    },

    async abortMultipart(_key, uploadId) {
      await fs.promises.rm(uploadDir(uploadId), { recursive: true, force: true });
    },

    async head(key) {
      try {
        return { size: (await fs.promises.stat(pathFor(key))).size };
      } catch (err) {
        if (err.code === 'ENOENT') return null;
        throw err;
      }
    },

    // Up to `length` bytes from `start`; fewer only past the end of the file.
    async readRange(key, start, length) {
      const handle = await fs.promises.open(pathFor(key), 'r');
      try {
        const buffer = Buffer.alloc(length);
        let filled = 0;
        while (filled < length) {
          const { bytesRead } = await handle.read(buffer, filled, length - filled, start + filled);
          if (!bytesRead) break;
          filled += bytesRead;
        }
        return buffer.subarray(0, filled);
      } finally {
        await handle.close();
      }
    },

    async downloadTo(key, filePath, maxBytes) {
      await pipeline(fs.createReadStream(pathFor(key)), limitBytes(maxBytes), fs.createWriteStream(filePath));
    },

    async delete(key) {
      await fs.promises.rm(pathFor(key), { force: true });
    },
  };
}

export { createLocalStorage };
