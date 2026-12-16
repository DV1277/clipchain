CREATE TABLE IF NOT EXISTS clips (
  id                   uuid PRIMARY KEY,
  created_at           timestamptz NOT NULL DEFAULT now(),
  status               text NOT NULL DEFAULT 'awaiting_upload',
  stages               jsonb NOT NULL DEFAULT '{}'::jsonb,
  storage_key          text NOT NULL UNIQUE,
  content_type         text NOT NULL,
  size_bytes           bigint NOT NULL,
  duration_seconds     real,
  sha256               char(64),
  frame_hashes         jsonb,
  title                text,
  category             text,
  location             text,
  wallet_address       text,
  demo                 boolean NOT NULL DEFAULT false,
  ip_hash              text,
  score_x10            integer CHECK (score_x10 BETWEEN 0 AND 100),
  receipt              jsonb,
  payout_lamports      bigint NOT NULL DEFAULT 0,
  payout_reason        text,
  duplicate_of         uuid REFERENCES clips(id),
  duplicate_kind       text,
  duplicate_similarity real,
  message              text,
  delete_after         timestamptz,
  storage_deleted_at   timestamptz
);
CREATE INDEX IF NOT EXISTS clips_sha256_idx ON clips (sha256);
CREATE INDEX IF NOT EXISTS clips_created_idx ON clips (created_at);
CREATE INDEX IF NOT EXISTS clips_wallet_idx ON clips (wallet_address, created_at);

-- clip_hash is unique on its own: the same file can be paid once, ever.
CREATE TABLE IF NOT EXISTS claims (
  id                      uuid PRIMARY KEY,
  clip_id                 uuid NOT NULL UNIQUE REFERENCES clips(id),
  clip_hash               char(64) NOT NULL UNIQUE,
  wallet_address          text NOT NULL,
  lamports                bigint NOT NULL CHECK (lamports > 0),
  status                  text NOT NULL DEFAULT 'pending',
  payout_mode             text NOT NULL,
  signature               text,
  last_valid_block_height bigint,
  error                   text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  confirmed_at            timestamptz
);

CREATE TABLE IF NOT EXISTS claim_challenges (
  nonce          text PRIMARY KEY,
  clip_id        uuid NOT NULL REFERENCES clips(id),
  wallet_address text NOT NULL,
  message        text NOT NULL,
  expires_at     timestamptz NOT NULL,
  used_at        timestamptz
);

CREATE TABLE IF NOT EXISTS feedback (
  id               uuid PRIMARY KEY,
  clip_id          uuid NOT NULL REFERENCES clips(id),
  score_felt_right text NOT NULL CHECK (score_felt_right IN ('yes', 'no', 'unsure')),
  reason_clear     text NOT NULL CHECK (reason_clear IN ('yes', 'partly', 'no')),
  comment          text,
  created_at       timestamptz NOT NULL DEFAULT now()
);
