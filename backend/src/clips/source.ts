// Names a video by a sample of its bytes (SOURCE_KEY in shared/flow.ts), so two
// clips cut from one video can be told apart from two videos. The browser does
// the same sums on the file the person picked.
import { createHash } from 'crypto';
import fs from 'fs';
import { SOURCE_KEY } from '../../../shared/flow.ts';

type Read = (start: number, length: number) => Promise<Buffer>;

async function hashSource(size: number, read: Read) {
  const { prefix, windowBytes, wholeFileUpTo } = SOURCE_KEY;
  const ranges = size <= wholeFileUpTo
    ? [[0, size]]
    : [[0, windowBytes], [Math.floor(size / 2) - windowBytes / 2, windowBytes], [size - windowBytes, windowBytes]];
  const hash = createHash('sha256').update(`${prefix}${size}:`, 'utf8');
  for (const [start, length] of ranges) {
    const bytes = await read(start, length);
    if (bytes.length !== length) throw new Error('the file changed while it was being read');
    hash.update(bytes);
  }
  return hash.digest('hex');
}

// Of a stored object, fetching only the parts that are hashed.
async function sourceKey(storage, key: string) {
  const object = await storage.head(key);
  if (!object) throw new Error('there is no file to name');
  return hashSource(object.size, (start, length) => storage.readRange(key, start, length));
}

// Of a file on this machine.
async function fileSourceKey(filePath: string) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const { size } = await handle.stat();
    return await hashSource(size, async (start, length) => {
      const buffer = Buffer.alloc(length);
      let filled = 0;
      while (filled < length) {
        const { bytesRead } = await handle.read(buffer, filled, length - filled, start + filled);
        if (!bytesRead) break;
        filled += bytesRead;
      }
      return buffer.subarray(0, filled);
    });
  } finally {
    await handle.close();
  }
}

export { sourceKey, fileSourceKey };
