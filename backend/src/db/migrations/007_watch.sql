-- Watch: opt-in sharing, guesses, reports and the audit log. Add only.

-- Set by the worker: the clip has flashing that must not autoplay. NULL means
-- not checked yet.
ALTER TABLE clips ADD COLUMN IF NOT EXISTS flashes boolean;
-- Openly licensed clips the owner imports to fill the first feed. Never paid.
ALTER TABLE clips ADD COLUMN IF NOT EXISTS is_example boolean NOT NULL DEFAULT false;
ALTER TABLE clips ADD COLUMN IF NOT EXISTS example_credit text;
ALTER TABLE clips ADD COLUMN IF NOT EXISTS example_licence text;
ALTER TABLE clips ADD COLUMN IF NOT EXISTS example_source text;
-- Hidden from Watch while an urgent report is open.
ALTER TABLE clips ADD COLUMN IF NOT EXISTS watch_hidden_at timestamptz;
-- A person took it down after a report: it cannot be shared again.
ALTER TABLE clips ADD COLUMN IF NOT EXISTS watch_blocked_at timestamptz;

-- One per clip. 'asked' with decided_at set means approved and waiting for the
-- worker to make the shared copy; only then is it 'live'.
CREATE TABLE IF NOT EXISTS shares (
  clip_id      uuid PRIMARY KEY REFERENCES clips(id),
  -- The id Watch shows. The clip's own id would give away its score, which
  -- anyone holding it can read.
  public_id    uuid NOT NULL UNIQUE,
  state        text NOT NULL CHECK (state IN ('asked', 'live', 'refused', 'taken_down')),
  title        text,
  place        text,
  -- Names of the shared copy, the same in the private and the public store.
  -- Kept until the files are known to be gone.
  video_key    text,
  poster_key   text,
  requested_by text,
  requested_at timestamptz NOT NULL,
  decided_by   text,
  decided_at   timestamptz,
  reason       text,
  copy_error   text,
  live_at      timestamptz,
  -- The score when it went live, so "Rarest" keeps a stable order.
  rank_x10     integer
);
CREATE INDEX IF NOT EXISTS shares_live_idx ON shares (live_at DESC) WHERE state = 'live';

-- A guess. It never changes a score or a bounty.
CREATE TABLE IF NOT EXISTS calls (
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  clip_id    uuid NOT NULL REFERENCES clips(id),
  level      text NOT NULL CHECK (level IN ('rare', 'seen')),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, clip_id)
);
CREATE INDEX IF NOT EXISTS calls_clip_idx ON calls (clip_id);

CREATE TABLE IF NOT EXISTS reports (
  ticket     text PRIMARY KEY,
  -- NULL when the link given matched no clip; the link is kept instead.
  clip_id    uuid REFERENCES clips(id),
  url        text,
  reason     text NOT NULL CHECK (reason IN ('intimate_image', 'child_safety', 'copyright', 'privacy', 'violence_danger', 'other')),
  details    text NOT NULL,
  contact    text,
  due_at     timestamptz NOT NULL,
  state      text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'taken_down', 'kept', 'closed')),
  note       text,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS reports_open_idx ON reports (due_at) WHERE state = 'open';
CREATE INDEX IF NOT EXISTS reports_clip_idx ON reports (clip_id);

-- Who did what, and when. Add only: the triggers refuse every change.
CREATE TABLE IF NOT EXISTS audit_log (
  id     bigserial PRIMARY KEY,
  actor  text NOT NULL,
  action text NOT NULL,
  target text NOT NULL,
  detail text,
  at     timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_log_actor_idx ON audit_log (actor, action, at);
CREATE INDEX IF NOT EXISTS audit_log_target_idx ON audit_log (target, at);

CREATE OR REPLACE FUNCTION audit_log_is_add_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is add only';
END $$;
DROP TRIGGER IF EXISTS audit_log_no_change ON audit_log;
CREATE TRIGGER audit_log_no_change BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_is_add_only();
DROP TRIGGER IF EXISTS audit_log_no_truncate ON audit_log;
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_is_add_only();
