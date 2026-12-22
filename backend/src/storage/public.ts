// The public store: shared copies only, never an original. A second bucket in
// production, a folder served by the API under /media on a developer's machine.
//   put(key, filePath, contentType)
//   delete(key)                  (deleting a missing object is not an error)
//   url(key)                     the address anyone can fetch it from
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { createS3Storage } from './s3.ts';

const PUBLIC_KEY = /^watch\/[0-9a-f-]{36}\.(mp4|jpg)$/;
// Short, so a copy cached on the way does not long outlive a takedown.
const CACHE_CONTROL = 'public, max-age=300';

const trimSlash = (url: string) => url.replace(/\/+$/, '');

function createLocalPublicStorage(dir: string, baseUrl: string) {
  const pathFor = (key: string) => {
    if (!PUBLIC_KEY.test(key)) throw new Error('invalid public key');
    return path.join(dir, key);
  };
  return {
    kind: 'local',
    async put(key: string, filePath: string, _contentType?: string) {
      const target = pathFor(key);
      const partial = `${target}.${randomUUID()}.part`;
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      try {
        await fs.promises.copyFile(filePath, partial);
        await fs.promises.rename(partial, target);
      } finally {
        await fs.promises.rm(partial, { force: true });
      }
    },
    async delete(key: string) {
      await fs.promises.rm(pathFor(key), { force: true });
    },
    url: (key: string) => `${trimSlash(baseUrl)}/${key}`,
    pathFor,
  };
}

function getPublicStorage(config) {
  const watch = config.watch ?? {};
  if (watch.publicBucket) {
    const bucket = createS3Storage({ ...config.s3, bucket: watch.publicBucket });
    return {
      kind: 's3',
      put: (key: string, filePath: string, contentType: string) => bucket.put(key, filePath, contentType, { cacheControl: CACHE_CONTROL }),
      delete: (key: string) => bucket.delete(key),
      url: (key: string) => `${trimSlash(watch.publicMediaUrl)}/${key}`,
    };
  }
  return createLocalPublicStorage(
    watch.localPublicDir ?? path.join(config.localObjectsDir, '../public'),
    watch.publicMediaUrl || `${trimSlash(config.publicApiUrl)}/media`,
  );
}

export { getPublicStorage, PUBLIC_KEY, CACHE_CONTROL };
