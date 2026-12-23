-- Daily limits that outlive the account, and the feed's page order. Add only.

-- Recorded when a clip is sent to be scored: was it sent before signing in?
-- user_id cannot say later, because signing in moves the clip and deleting the
-- account clears it.
ALTER TABLE clips ADD COLUMN IF NOT EXISTS submitted_temporary boolean;
-- Who sent it, as keyed hashes (auth/submitter.ts): of the account's id, and,
-- once the account is deleted, of the ways it signed in. Cleared with ip_hash
-- after the daily limits no longer need them.
ALTER TABLE clips ADD COLUMN IF NOT EXISTS submitter_keys text[];

-- Watch is read a page at a time, in this order (watch/feed.ts).
CREATE INDEX IF NOT EXISTS shares_feed_idx ON shares (live_at DESC, public_id) WHERE state = 'live';
