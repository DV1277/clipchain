// Deleting shared copies. A copy lives in the public store while it is live,
// with a private master beside the originals, so hiding it is one delete and
// restoring it needs no original (those go after 30 days).
import { getPublicStorage } from '../storage/public.ts';
import { isHeld } from './preserve.ts';

// Called with the addresses of public copies that were just deleted.
// TODO for hosting: ask the CDN in front of the public bucket to drop them
// (Cloudflare: POST /zones/:zone/purge_cache with { files: urls }). Until then
// a cached copy can live for the objects' max-age.
async function purgePublicCache(_urls: string[]) {}

function createWatchFiles({
  db, storage, config, logger, clock = () => new Date(), publicStore = getPublicStorage(config), purge = purgePublicCache,
}) {
  const keysOf = async (clipId: string): Promise<string[]> => {
    const { rows: [share] } = await db.query('SELECT video_key, poster_key FROM shares WHERE clip_id = $1', [clipId]);
    return share ? [share.video_key, share.poster_key].filter(Boolean) : [];
  };

  // False when something could not be deleted. The sweep tries again.
  async function removePublic(clipId: string): Promise<boolean> {
    const keys = await keysOf(clipId);
    if (!keys.length) return true;
    try {
      for (const key of keys) await publicStore.delete(key);
      await purge(keys.map((key) => publicStore.url(key)));
      return true;
    } catch (err) {
      logger.error(`[watch] could not delete the public copy of ${clipId}:`, err.message);
      return false;
    }
  }

  // Both copies, for a share that is over. The names are forgotten only when the
  // files are gone and no copy job can still write them. A clip held for child
  // safety loses its public copy only.
  async function removeAll(clipId: string): Promise<void> {
    const keys = await keysOf(clipId);
    if (!await removePublic(clipId)) return;
    if (await isHeld(db, clipId, clock())) return;
    try {
      for (const key of keys) await storage.delete(key);
    } catch (err) {
      logger.error(`[watch] could not delete the private copy of ${clipId}:`, err.message);
      return;
    }
    await db.query(
      `UPDATE shares SET video_key = NULL, poster_key = NULL
       WHERE clip_id = $1 AND state IN ('refused', 'taken_down')
         AND NOT EXISTS (SELECT 1 FROM jobs WHERE kind = 'copy' AND clip_id = $1 AND state <> 'done')`,
      [clipId],
    );
  }

  return { publicStore, removePublic, removeAll };
}

export { createWatchFiles, purgePublicCache };
