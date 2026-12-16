const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { pipeline } = require('stream/promises');
const { limitBytes } = require('./limit');

const KEY_PATTERN = /^clips\/[0-9a-f-]{36}\.(mp4|mov|webm)$/;

// Development storage. Uploads go through PUT /api/uploads/local/:clipId.
function createLocalStorage({ localObjectsDir, publicApiUrl }) {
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

    async head(key) {
      try {
        return { size: (await fs.promises.stat(pathFor(key))).size };
      } catch (err) {
        if (err.code === 'ENOENT') return null;
        throw err;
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

module.exports = { createLocalStorage };
