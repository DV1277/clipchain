import fs from 'fs';
import { pipeline } from 'stream/promises';
import {
  S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand, DeleteObjectCommand,
  CreateMultipartUploadCommand, UploadPartCommand, ListPartsCommand,
  CompleteMultipartUploadCommand, AbortMultipartUploadCommand, CopyObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { limitBytes } from './limit.ts';

const UPLOAD_URL_SECONDS = 10 * 60;
const VIEW_URL_SECONDS = 5 * 60;

const isGone = (err) => err.name === 'NoSuchUpload' || err.Code === 'NoSuchUpload';

// The bucket must already exist. This code never creates buckets and never
// sets an ACL, so objects keep the bucket's private default. Tests pass their
// own `send` to stand in for the bucket.
function createS3Storage({ endpoint, region, bucket, accessKeyId, secretAccessKey }, { send = null }: { send?: ((command: any) => Promise<any>) | null } = {}) {
  if (!accessKeyId || !secretAccessKey) {
    throw new Error('S3_BUCKET is set but S3_ACCESS_KEY_ID or S3_SECRET_ACCESS_KEY is missing');
  }
  const client = new S3Client({
    endpoint: endpoint || undefined,
    region,
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: true,
    // The SDK's default adds a checksum of an empty body to presigned URLs,
    // which makes real uploads fail.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  const call = send ?? ((command): Promise<any> => client.send(command));

  return {
    kind: 's3',

    async presignPut({ key, contentType, size }) {
      const command = new PutObjectCommand({
        Bucket: bucket, Key: key, ContentType: contentType, ContentLength: size,
      });
      const url = await getSignedUrl(client, command, {
        expiresIn: UPLOAD_URL_SECONDS,
        signableHeaders: new Set(['host', 'content-type', 'content-length']),
      });
      // Content-Length is signed too, but browsers set it themselves and
      // refuse to let scripts do it, so it is not listed here.
      return { url, method: 'PUT', headers: { 'Content-Type': contentType } };
    },

    async presignGet(key) {
      const command = new GetObjectCommand({ Bucket: bucket, Key: key });
      const url = await getSignedUrl(client, command, { expiresIn: VIEW_URL_SECONDS });
      return { url, expiresInSeconds: VIEW_URL_SECONDS };
    },

    // Stores a file the server made itself: a still frame or a trimmed video.
    // It is streamed, so a large video is not held in memory.
    async put(key, filePath, contentType, { cacheControl }: { cacheControl?: string } = {}) {
      const { size } = await fs.promises.stat(filePath);
      const Body = fs.createReadStream(filePath);
      try {
        await call(new PutObjectCommand({
          Bucket: bucket, Key: key, Body, ContentLength: size, ContentType: contentType,
          ...(cacheControl && { CacheControl: cacheControl }),
        }));
      } finally {
        Body.destroy();
      }
    },

    // Within the bucket, without the bytes passing through here. Our keys hold
    // nothing that would need escaping in CopySource.
    async copy(from, to) {
      await call(new CopyObjectCommand({ Bucket: bucket, Key: to, CopySource: `${bucket}/${from}` }));
    },

    async createMultipart({ key, contentType }) {
      const { UploadId } = await call(new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: contentType }));
      return { uploadId: UploadId };
    },

    // The part's length is signed, so a link cannot be used to send more.
    async presignPart({ key, uploadId, partNumber, size, linkSeconds }) {
      const command = new UploadPartCommand({
        Bucket: bucket, Key: key, UploadId: uploadId, PartNumber: partNumber, ContentLength: size,
      });
      const url = await getSignedUrl(client, command, {
        expiresIn: linkSeconds,
        signableHeaders: new Set(['host', 'content-length']),
      });
      return { url };
    },

    // null when there is no such upload: completed, aborted or never made.
    async listParts(key, uploadId) {
      const parts = [];
      let marker;
      try {
        do {
          const page = await call(new ListPartsCommand({ Bucket: bucket, Key: key, UploadId: uploadId, PartNumberMarker: marker }));
          for (const p of page.Parts ?? []) parts.push({ partNumber: p.PartNumber, size: p.Size, etag: p.ETag });
          marker = page.IsTruncated ? page.NextPartNumberMarker : undefined;
        } while (marker !== undefined);
      } catch (err) {
        if (isGone(err)) return null;
        throw err;
      }
      return parts;
    },

    async completeMultipart(key, uploadId, parts) {
      await call(new CompleteMultipartUploadCommand({
        Bucket: bucket,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
      }));
    },

    async abortMultipart(key, uploadId) {
      try {
        await call(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }));
      } catch (err) {
        if (!isGone(err)) throw err;
      }
    },

    async head(key) {
      try {
        const result = await call(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return { size: result.ContentLength };
      } catch (err) {
        if (err.$metadata?.httpStatusCode === 404) return null;
        throw err;
      }
    },

    // Up to `length` bytes from `start`; fewer only past the end of the object.
    async readRange(key, start, length) {
      const result = await call(new GetObjectCommand({ Bucket: bucket, Key: key, Range: `bytes=${start}-${start + length - 1}` }));
      const chunks = [];
      let total = 0;
      for await (const chunk of result.Body) {
        total += chunk.length;
        // A store that ignored the range would send the whole video.
        if (total > length) throw new Error('the store sent more than the range asked for');
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    },

    async downloadTo(key, filePath, maxBytes) {
      const result = await call(new GetObjectCommand({ Bucket: bucket, Key: key }));
      await pipeline(result.Body as NodeJS.ReadableStream, limitBytes(maxBytes), fs.createWriteStream(filePath));
    },

    async delete(key) {
      await call(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

export { createS3Storage };
