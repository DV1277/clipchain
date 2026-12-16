-- Stops a clip that crashes the server from being retried on every boot.
ALTER TABLE clips ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;

-- Holds the random salt used to hash IP addresses.
CREATE TABLE IF NOT EXISTS app_settings (
  key   text PRIMARY KEY,
  value text NOT NULL
);

CREATE INDEX IF NOT EXISTS clips_ip_idx ON clips (ip_hash, created_at);
CREATE INDEX IF NOT EXISTS clips_delete_after_idx ON clips (delete_after) WHERE storage_deleted_at IS NULL;
