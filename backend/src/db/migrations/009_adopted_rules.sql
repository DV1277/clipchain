-- A kept clip is not hidden again by an urgent report of the same reason, child
-- safety excepted. Add only.

-- True: filed after a person had kept the clip against this reason, so it hid
-- nothing. A column that says what a report did not do, so that every report
-- from before this, and any saved without it, counts as hiding.
ALTER TABLE reports ADD COLUMN IF NOT EXISTS after_keep boolean NOT NULL DEFAULT false;

-- shares.rank_x10 is no longer written or read: the "Rarest" order is gone.

-- What a copyright report must hold, kept with it.
ALTER TABLE reports ADD COLUMN IF NOT EXISTS copyright jsonb;
-- A child-safety report sent on to NCMEC: the number NCMEC gave, and how long
-- the clip's files and record are kept.
ALTER TABLE reports ADD COLUMN IF NOT EXISTS cybertip_report text;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS preserve_until timestamptz;
ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_state_check;
ALTER TABLE reports ADD CONSTRAINT reports_state_check CHECK (state IN ('open', 'taken_down', 'kept', 'closed', 'reported'));
-- When a closed report's contact details and words were deleted.
ALTER TABLE reports ADD COLUMN IF NOT EXISTS redacted_at timestamptz;
ALTER TABLE reports ALTER COLUMN details DROP NOT NULL;

-- One per clip held for child safety (watch/preserve.ts): the copies of its
-- files, and once reported the record as it was then. Kept apart from the
-- account, and deleted when the clip is held no longer.
CREATE TABLE IF NOT EXISTS preservations (
  clip_id  uuid PRIMARY KEY REFERENCES clips(id),
  files    text[] NOT NULL DEFAULT '{}',
  record   jsonb,
  saved_at timestamptz NOT NULL
);
