const { createS3Storage } = require('./s3');
const { createLocalStorage } = require('./local');

// Both drivers share one interface:
//   presignPut({ clipId, key, contentType, size }) -> { url, method, headers }
//   presignGet(key)              -> { url, expiresInSeconds }, or { path } on local disk
//   head(key)                    -> { size } or null when the object is missing
//   downloadTo(key, filePath, maxBytes)
//   delete(key)                  (deleting a missing object is not an error)
function getStorage(config) {
  return config.s3.bucket ? createS3Storage(config.s3) : createLocalStorage(config);
}

module.exports = { getStorage };
