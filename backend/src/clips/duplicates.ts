// Which earlier clips make a new one a duplicate?
//
// Only a clip that was submitted with a wallet AND got a verdict, from the two
// models or from a person. In detail:
//
//   demo clip                blocks nobody. It can never be paid, so trying a
//                            clip without a wallet must not cost you the bounty.
//   error, unscorable        blocks nobody. A crash, an AI outage or a bad file
//                            is not a verdict, and the owner may try again.
//   duplicate                blocks nobody by itself. The clip it copied does.
//   scored                   blocks, even below the paying score or before it is
//                            claimed.
//   needs_review             blocks. Both models answered, and a person decides
//                            next. The one exception is a receipt whose agreement
//                            is 'single': one model was unavailable, which is an
//                            outage and not a verdict.
//   rejected                 blocks. A person has decided.
//
// Without the last three, the same file could be sent in again and again until
// the models happened to score it higher, or be sent in by a second wallet.
//
// The cost of this rule is that the first wallet to submit a clip wins. We have
// no way to prove who filmed it; the submitter confirms that they hold the rights.
//
// Demo clips are not checked at all. They are never paid.
const BLOCKING = `NOT demo AND (
  status IN ('scored', 'rejected')
  OR (status = 'needs_review' AND receipt->>'agreement' <> 'single')
)`;

async function findExact(db, clipId, sha256) {
  const { rows } = await db.query(
    `SELECT id FROM clips WHERE sha256 = $1 AND id <> $2 AND ${BLOCKING} ORDER BY created_at LIMIT 1`,
    [sha256, clipId],
  );
  return rows[0] ? { id: rows[0].id, kind: 'exact', similarity: 1 } : null;
}

// Compares against every blocking clip. That is fine for thousands of clips;
// beyond that this needs an index built for similarity search.
async function findNear(db, clipId, hashes, { similarity, threshold }) {
  if (!hashes.length) return null;
  const { rows } = await db.query(
    `SELECT id, frame_hashes FROM clips WHERE frame_hashes IS NOT NULL AND id <> $1 AND ${BLOCKING}`,
    [clipId],
  );
  let best = null;
  for (const row of rows) {
    const score = similarity(hashes, row.frame_hashes);
    if (score >= threshold && (!best || score > best.similarity)) {
      best = { id: row.id, kind: 'near', similarity: score };
    }
  }
  return best;
}

// One video, one score: two parts of a long video are not two clips. A clip
// holds its video under two names (clips/source.ts): the file that arrived, and
// the video the browser says it was cut from. Both are compared with both, so a
// made-up name cannot get one uploaded file scored twice. As well as the clips
// above, one still being processed holds its video.
async function findSameSource(db, clipId, keys) {
  const { rows } = await db.query(
    `SELECT id FROM clips
     WHERE id <> $1 AND (upload_key = ANY($2::text[]) OR source_key = ANY($2::text[]))
       AND (status = 'processing' AND NOT demo OR ${BLOCKING})
     ORDER BY created_at LIMIT 1`,
    [clipId, keys.filter(Boolean)],
  );
  return rows[0] ? { id: rows[0].id, kind: 'source', similarity: 1 } : null;
}

async function findDuplicate(db, { clipId, sha256, hashes }, matcher) {
  return (await findExact(db, clipId, sha256)) || findNear(db, clipId, hashes, matcher);
}

export { findDuplicate, findExact, findSameSource };
