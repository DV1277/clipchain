const { Router } = require('express');
const { randomUUID } = require('crypto');
const { ApiError, asyncRoute } = require('../lib/errors');
const { EXTENSIONS, body, clipId, invalid, oneOf } = require('../lib/validate');
const { initialStages } = require('../clips/view');
const { DAY_MS } = require('../clips/retention');

module.exports = function uploadRoutes({ db, storage, config, clock, limiter, hashIp }) {
  const router = Router();
  const { maxClipBytes } = config.limits;
  const tooLarge = () => new ApiError(413, 'clip_too_large',
    `Clips must be ${Math.floor(maxClipBytes / (1024 * 1024))} MB or smaller.`);

  router.post('/uploads', limiter('uploads', { perHour: 30 }), asyncRoute(async (req, res) => {
    const input = body(req);
    const contentType = oneOf(input.contentType, 'contentType', Object.keys(EXTENSIONS));
    const { size } = input;
    if (!Number.isSafeInteger(size) || size <= 0) throw invalid('size must be the file size in bytes.');
    if (size > maxClipBytes) throw tooLarge();

    const id = randomUUID();
    const key = `clips/${randomUUID()}.${EXTENSIONS[contentType]}`;
    const now = clock();
    const upload = await storage.presignPut({ clipId: id, key, contentType, size });
    await db.query(
      `INSERT INTO clips (id, created_at, stages, storage_key, content_type, size_bytes, ip_hash, delete_after)
       VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8)`,
      [id, now, JSON.stringify(initialStages()), key, contentType, size, await hashIp(req.ip),
        new Date(now.getTime() + DAY_MS)],
    );
    res.status(201).json({ clipId: id, upload });
  }));

  // In production the browser uploads straight to the bucket instead.
  if (storage.kind === 'local') {
    router.put('/uploads/local/:clipId', asyncRoute(async (req, res) => {
      const { rows } = await db.query(
        `SELECT * FROM clips WHERE id = $1 AND status = 'awaiting_upload' AND storage_deleted_at IS NULL`,
        [clipId(req.params.clipId)],
      );
      const clip = rows[0];
      if (!clip) throw new ApiError(404, 'not_found', 'There is no upload waiting with that id.');
      if (req.headers['content-type'] !== clip.content_type) throw invalid('The file type does not match the upload.');
      // Mirrors S3, where the signed length must match exactly.
      if (Number(req.headers['content-length']) !== clip.size_bytes) throw invalid('The file size does not match the upload.');
      await storage.write(clip.storage_key, req, clip.size_bytes);
      res.json({ ok: true });
    }));
  }

  return router;
};
