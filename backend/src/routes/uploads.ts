import { Router } from 'express';
import { randomUUID } from 'crypto';
import type { UploadPartLink, UploadProgress, UploadSession } from '../../../shared/flow.ts';
import { ApiError, asyncRoute } from '../lib/errors.ts';
import { EXTENSIONS, body, clipId, invalid, oneOf } from '../lib/validate.ts';
import { initialStages, ownedByAnother } from '../clips/view.ts';
import { DAY_MS } from '../clips/retention.ts';

const MAX_LINKS = 100; // per answer; ask /parts for the rest

// Errors from the bucket that mean "the parts changed under us", not a fault.
const PART_ERRORS = ['NoSuchUpload', 'InvalidPart', 'InvalidPartOrder', 'EntityTooSmall'];

export default function uploadRoutes({ db, storage, config, clock, logger, limiter, hashIp }) {
  const router = Router();
  const { maxClipBytes } = config.limits;
  const { partBytes, linkSeconds } = config.uploads;
  const tooLarge = () => new ApiError(413, 'clip_too_large',
    `Clips must be ${Math.floor(maxClipBytes / (1024 * 1024))} MB or smaller.`);
  const noUpload = () => new ApiError(404, 'not_found', 'There is no upload with that id.');
  const gone = () => new ApiError(409, 'upload_missing', 'The upload has expired. Please start again.');
  const alreadySubmitted = () => new ApiError(409, 'already_submitted', 'This clip has already been submitted.');
  const sizeMismatch = () => new ApiError(409, 'size_mismatch', 'What arrived is not the size of the file. Please start again.');

  // Every part is part_size bytes except the last one.
  const expectedSize = (clip, partNumber) => (partNumber < clip.part_count
    ? clip.part_size
    : clip.size_bytes - clip.part_size * (clip.part_count - 1));
  const allParts = (clip) => Array.from({ length: clip.part_count }, (_, i) => i + 1);

  async function links(clip, partNumbers): Promise<UploadPartLink[]> {
    const expiresAt = new Date(clock().getTime() + linkSeconds * 1000);
    return Promise.all(partNumbers.map(async (partNumber) => {
      const { url } = await storage.presignPart({
        clipId: clip.id, key: clip.storage_key, uploadId: clip.upload_id, partNumber,
        size: expectedSize(clip, partNumber), expiresAt, linkSeconds,
      });
      return { partNumber, url, expiresAt: expiresAt.toISOString() };
    }));
  }

  // A clip that belongs to someone else looks the same as one that is not there.
  async function loadUpload(req) {
    const { rows } = await db.query('SELECT * FROM clips WHERE id = $1', [clipId(req.params.clipId)]);
    const clip = rows[0];
    if (!clip || !clip.part_count || ownedByAnother(clip, req.userId ?? null)) throw noUpload();
    return clip;
  }

  const stored = async (clip) => (await storage.head(clip.storage_key))?.size === clip.size_bytes;

  // The file is in storage, so an open multipart upload has no further use.
  // Retention aborts it later if this fails.
  async function closeUpload(clip) {
    if (!clip.upload_id) return;
    try {
      await storage.abortMultipart(clip.storage_key, clip.upload_id);
      await db.query('UPDATE clips SET upload_id = NULL WHERE id = $1', [clip.id]);
    } catch (err) {
      logger.error(`[uploads] could not close the upload of ${clip.id}:`, err.message);
    }
  }

  router.post('/uploads', limiter('uploads', { perHour: 30 }), asyncRoute(async (req, res) => {
    const input = body(req);
    const contentType = oneOf(input.contentType, 'contentType', Object.keys(EXTENSIONS));
    const { size } = input;
    if (!Number.isSafeInteger(size) || size <= 0) throw invalid('size must be the file size in bytes.');
    if (size > maxClipBytes) throw tooLarge();

    const id = randomUUID();
    const key = `clips/${randomUUID()}.${EXTENSIONS[contentType]}`;
    const now = clock();
    const partSize = Math.min(partBytes, size);
    const partCount = Math.ceil(size / partSize);
    // The single PUT link is for the old website, which reads only `upload`.
    const upload = await storage.presignPut({ clipId: id, key, contentType, size });
    const { uploadId } = await storage.createMultipart({ key, contentType });
    const { rows: [clip] } = await db.query(
      `INSERT INTO clips (id, created_at, stages, storage_key, content_type, size_bytes, ip_hash, delete_after,
         user_id, upload_id, part_size, part_count)
       VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
      [id, now, JSON.stringify(initialStages()), key, contentType, size, await hashIp(req.ip),
        new Date(now.getTime() + DAY_MS), req.userId ?? null, uploadId, partSize, partCount],
    );
    const session: UploadSession = {
      clipId: id, partSize, partCount, parts: await links(clip, allParts(clip).slice(0, MAX_LINKS)),
    };
    res.status(201).json({ ...session, upload });
  }));

  router.get('/uploads/:clipId', limiter('upload-progress', { perHour: 600 }), asyncRoute(async (req, res) => {
    const clip = await loadUpload(req);
    const progress: UploadProgress = {
      clipId: clip.id, size: clip.size_bytes, partSize: clip.part_size, partCount: clip.part_count,
      uploadedParts: allParts(clip), complete: true,
    };
    if (clip.status === 'awaiting_upload') {
      if (clip.storage_deleted_at) throw gone();
      if (!await stored(clip)) {
        const parts = clip.upload_id ? await storage.listParts(clip.storage_key, clip.upload_id) : null;
        if (!parts) throw gone();
        // A part of the wrong size is not held: it has to be sent again.
        progress.uploadedParts = parts
          .filter((p) => p.partNumber <= clip.part_count && p.size === expectedSize(clip, p.partNumber))
          .map((p) => p.partNumber);
        progress.complete = false;
      }
    }
    res.set('Cache-Control', 'private, no-store').json(progress);
  }));

  router.post('/uploads/:clipId/parts', limiter('upload-parts', { perHour: 120 }), asyncRoute(async (req, res) => {
    const { partNumbers } = body(req);
    const clip = await loadUpload(req);
    if (clip.status !== 'awaiting_upload') throw alreadySubmitted();
    if (!clip.upload_id) throw new ApiError(409, 'upload_complete', 'This file has already arrived.');
    if (clip.storage_deleted_at) throw gone();
    if (!Array.isArray(partNumbers) || !partNumbers.length || partNumbers.length > clip.part_count
      || !partNumbers.every((n) => Number.isSafeInteger(n) && n >= 1 && n <= clip.part_count)) {
      throw invalid(`partNumbers must be a list of numbers from 1 to ${clip.part_count}.`);
    }
    res.json({ parts: await links(clip, [...new Set(partNumbers)].slice(0, MAX_LINKS)) });
  }));

  // The browser sends nothing and reads no ETags: the server lists what it holds.
  router.post('/uploads/:clipId/complete', limiter('upload-complete', { perHour: 120 }), asyncRoute(async (req, res) => {
    const clip = await loadUpload(req);
    if (clip.status !== 'awaiting_upload') throw alreadySubmitted();
    if (clip.storage_deleted_at) throw gone();
    const done = async () => {
      await closeUpload(clip);
      res.json({ clipId: clip.id, size: clip.size_bytes });
    };
    // Asked twice, or the old single PUT was used.
    if (await stored(clip)) return done();

    const parts = clip.upload_id ? await storage.listParts(clip.storage_key, clip.upload_id) : null;
    if (!parts) {
      if (await stored(clip)) return done(); // another request finished it just now
      throw gone();
    }
    const held = new Map(parts.map((p) => [p.partNumber, p]));
    const missing = allParts(clip).filter((n) => !held.has(n));
    if (missing.length) {
      throw new ApiError(409, 'upload_incomplete', `${missing.length} of ${clip.part_count} parts have not arrived.`);
    }
    const total = parts.reduce((sum, p) => sum + p.size, 0);
    if (total !== clip.size_bytes || parts.some((p) => p.size !== expectedSize(clip, p.partNumber))) throw sizeMismatch();

    try {
      await storage.completeMultipart(clip.storage_key, clip.upload_id, parts);
    } catch (err) {
      if (await stored(clip)) return done();
      if (err.code === 'ENOENT' || PART_ERRORS.includes(err.name)) {
        throw new ApiError(409, 'upload_incomplete', 'The parts changed while they were being joined. Please try again.');
      }
      throw err;
    }
    const object = await storage.head(clip.storage_key);
    await db.query('UPDATE clips SET upload_id = NULL WHERE id = $1', [clip.id]);
    if (object?.size !== clip.size_bytes) {
      await storage.delete(clip.storage_key);
      throw sizeMismatch();
    }
    res.json({ clipId: clip.id, size: clip.size_bytes });
  }));

  // In production the browser uploads straight to the bucket instead. Like the
  // bucket's links, these need no sign-in: the link itself is the permission.
  if (storage.kind === 'local') {
    const waiting = async (id) => {
      const { rows } = await db.query(
        `SELECT * FROM clips WHERE id = $1 AND status = 'awaiting_upload' AND storage_deleted_at IS NULL`,
        [clipId(id)],
      );
      if (!rows[0]) throw new ApiError(404, 'not_found', 'There is no upload waiting with that id.');
      return rows[0];
    };

    router.put('/uploads/local/:clipId', asyncRoute(async (req, res) => {
      const clip = await waiting(req.params.clipId);
      if (req.headers['content-type'] !== clip.content_type) throw invalid('The file type does not match the upload.');
      // Mirrors S3, where the signed length must match exactly.
      if (Number(req.headers['content-length']) !== clip.size_bytes) throw invalid('The file size does not match the upload.');
      await storage.write(clip.storage_key, req, clip.size_bytes);
      res.json({ ok: true });
    }));

    router.put('/uploads/local/:clipId/parts/:partNumber', asyncRoute(async (req, res) => {
      const clip = await waiting(req.params.clipId);
      const partNumber = /^[1-9]\d{0,4}$/.test(req.params.partNumber) ? Number(req.params.partNumber) : 0;
      if (!clip.upload_id || !partNumber || partNumber > clip.part_count) throw noUpload();
      const { expires, signature } = req.query;
      if (!storage.verifyPartLink({ clipId: clip.id, uploadId: clip.upload_id, partNumber, expires, signature, now: clock() })) {
        throw new ApiError(403, 'link_expired', 'This upload link has expired. Ask for a new one.');
      }
      const size = expectedSize(clip, partNumber);
      if (Number(req.headers['content-length']) !== size) throw invalid('The part size does not match the upload.');
      try {
        await storage.writePart(clip.upload_id, partNumber, req, size);
      } catch (err) {
        if (err.code === 'ENOENT') throw gone();
        if (err.code === 'incomplete') throw invalid('The part did not arrive in full.');
        throw err;
      }
      res.json({ ok: true });
    }));
  }

  return router;
};
