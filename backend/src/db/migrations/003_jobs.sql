-- Work waiting for the scoring worker. Any number of worker processes can
-- share it: a job is taken with FOR UPDATE SKIP LOCKED and held by a lease
-- that the worker renews while it works. If the worker dies, the lease runs
-- out and another worker takes the job.
CREATE TABLE IF NOT EXISTS jobs (
  id           bigserial PRIMARY KEY,
  kind         text NOT NULL,
  clip_id      uuid NOT NULL REFERENCES clips(id),
  state        text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'running', 'done')),
  attempts     integer NOT NULL DEFAULT 0,
  run_after    timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz
);

-- One open job per clip and kind, so enqueueing twice is harmless.
CREATE UNIQUE INDEX IF NOT EXISTS jobs_one_open_idx ON jobs (kind, clip_id) WHERE state <> 'done';
CREATE INDEX IF NOT EXISTS jobs_ready_idx ON jobs (run_after) WHERE state <> 'done';
