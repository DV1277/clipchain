// What happens to notification rows when something happens to a clip or an
// account. Kept apart from sending (notify/send.ts), so the code that records an
// event needs no web-push.
type Kind = 'score_ready' | 'decided' | 'bounty_sent';

// Call with the transaction that changes the clip, so the two cannot disagree.
// Each kind is reported once per clip. A clip with no account has nobody to tell.
const queueNotification = (tx, clipId: string, kind: Kind, now: Date) => tx.query(
  `INSERT INTO notification_outbox (clip_id, kind, created_at)
   SELECT id, $2, $3 FROM clips WHERE id = $1 AND user_id IS NOT NULL AND deleted_at IS NULL
   ON CONFLICT (clip_id, kind) DO NOTHING`,
  [clipId, kind, now],
);

// Moves one account's browsers and switches to another, inside the transaction
// that moves its clips. The account that stays keeps its own switches if it has
// any.
async function movePush(tx, fromId: string, toId: string) {
  await tx.query('UPDATE push_subscriptions SET user_id = $2 WHERE user_id = $1', [fromId, toId]);
  await tx.query(
    `INSERT INTO push_settings (user_id, score_ready, decided, bounty_sent)
     SELECT $2, score_ready, decided, bounty_sent FROM push_settings WHERE user_id = $1
     ON CONFLICT (user_id) DO NOTHING`,
    [fromId, toId],
  );
}

export { queueNotification, movePush };
export type { Kind };
