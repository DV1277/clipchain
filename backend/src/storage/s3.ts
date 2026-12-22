const fs = require('fs');
const { pipeline } = require('stream/promises');
const {
  S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand, DeleteObjectCommand,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { limitBytes } = require('./limit');

const UPLOAD_URL_SECONDS = 10 * 60;
const VIEW_URL_SECONDS = 5 * 60;

// The bucket must already exist. This code never creates buckets and never
// sets an ACL, so objects keep the bucket's private default.
function createS3Storage({ endpoint, region, bucket, accessKeyId, secretAccessKey }) {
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

    async head(key) {
      try {
        const result = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return { size: result.ContentLength };
      } catch (err) {
        if (err.$metadata?.httpStatusCode === 404) return null;
        throw err;
      }
    },

    async downloadTo(key, filePath, maxBytes) {
      const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      await pipeline(result.Body, limitBytes(maxBytes), fs.createWriteStream(filePath));
    },

    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

module.exports = { createS3Storage };
