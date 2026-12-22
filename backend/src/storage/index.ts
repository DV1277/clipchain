import { createS3Storage } from './s3.ts';
import { createLocalStorage } from './local.ts';

// Both drivers share one interface:
//   presignPut({ clipId, key, contentType, size }) -> { url, method, headers }
//   presignGet(key)              -> { url, expiresInSeconds }, or { path } on local disk
//   head(key)                    -> { size } or null when the object is missing
//   downloadTo(key, filePath, maxBytes)
//   delete(key)                  (deleting a missing object is not an error)
//   readRange(key, start, length)                -> Buffer
//   put(key, filePath, contentType)   for files the server made
// and, for uploads in pieces:
//   createMultipart({ key, contentType })        -> { uploadId }
//   presignPart({ clipId, key, uploadId, partNumber, size, expiresAt, linkSeconds }) -> { url }
//   listParts(key, uploadId)                     -> [{ partNumber, size, etag }] or null when gone
//   completeMultipart(key, uploadId, parts)
//   abortMultipart(key, uploadId)                (aborting a missing upload is not an error)
function getStorage(config) {
  return config.s3.bucket ? createS3Storage(config.s3) : createLocalStorage(config);
}

export { getStorage };
