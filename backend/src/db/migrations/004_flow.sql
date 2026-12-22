-- The new scoring flow: uploads in pieces, trim points, a still frame, a title
-- from the model, and clips that belong to an account. Add only.

-- No foreign key: the account tables arrive in a later migration.
ALTER TABLE clips ADD COLUMN IF NOT EXISTS user_id text;
ALTER TABLE clips ADD COLUMN IF NOT EXISTS still_key text;
-- The part that was scored, in seconds of the uploaded file. Both NULL means all of it.
ALTER TABLE clips ADD COLUMN IF NOT EXISTS trim_start double precision;
ALTER TABLE clips ADD COLUMN IF NOT EXISTS trim_end double precision;
ALTER TABLE clips ADD COLUMN IF NOT EXISTS title_source text CHECK (title_source IN ('model', 'owner'));
ALTER TABLE clips ADD COLUMN IF NOT EXISTS consented_at timestamptz;
-- upload_id is set while a multipart upload is open, and cleared once it is
-- completed or aborted.
ALTER TABLE clips ADD COLUMN IF NOT EXISTS upload_id text;
ALTER TABLE clips ADD COLUMN IF NOT EXISTS part_size integer;
ALTER TABLE clips ADD COLUMN IF NOT EXISTS part_count integer;

CREATE INDEX IF NOT EXISTS clips_user_idx ON clips (user_id, created_at);

-- One video, one score (see SOURCE_KEY in shared/flow.ts). declared_source_key
-- is what the browser says the picked video was. The worker sets upload_key (the
-- file that arrived) and source_key (the declared one, or else upload_key), and
-- having them set is how a clip holds its video.
ALTER TABLE clips ADD COLUMN IF NOT EXISTS declared_source_key text;
ALTER TABLE clips ADD COLUMN IF NOT EXISTS upload_key text;
ALTER TABLE clips ADD COLUMN IF NOT EXISTS source_key text;
CREATE INDEX IF NOT EXISTS clips_upload_key_idx ON clips (upload_key) WHERE upload_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS clips_source_key_idx ON clips (source_key) WHERE source_key IS NOT NULL;

-- When the server trims, the cut file takes the original's place. trim_applied
-- says storage_key is already the cut one, so a retried job does not cut again.
-- spare_key is a stored file that is not the clip's and has to be deleted: the
-- cut file before it takes over, the original afterwards.
ALTER TABLE clips ADD COLUMN IF NOT EXISTS trim_applied boolean NOT NULL DEFAULT false;
ALTER TABLE clips ADD COLUMN IF NOT EXISTS spare_key text;
CREATE INDEX IF NOT EXISTS clips_spare_idx ON clips (created_at) WHERE spare_key IS NOT NULL;

-- Hourly request limits, shared by every server. One row per limit and caller.
-- client_hash is the keyed hash of the IP address, never the address.
CREATE TABLE IF NOT EXISTS request_limits (
  name        text NOT NULL,
  client_hash text NOT NULL,
  hits        integer NOT NULL,
  resets_at   timestamptz NOT NULL,
  PRIMARY KEY (name, client_hash)
);
CREATE INDEX IF NOT EXISTS request_limits_resets_idx ON request_limits (resets_at);

-- The new result screen asks one question: did the score feel too low, about
-- right or too high. It no longer asks whether the reason was clear.
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_score_felt_right_check;
ALTER TABLE feedback ADD CONSTRAINT feedback_score_felt_right_check
  CHECK (score_felt_right IN ('yes', 'no', 'unsure', 'too_low', 'about_right', 'too_high'));
ALTER TABLE feedback ALTER COLUMN reason_clear DROP NOT NULL;
