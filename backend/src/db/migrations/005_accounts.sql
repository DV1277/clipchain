-- Accounts and claiming. The first five tables are Better Auth's, under our
-- names; backend/src/auth/index.ts maps its field names to these columns, and
-- a test compares the two.
CREATE TABLE IF NOT EXISTS users (
  id             text PRIMARY KEY,
  name           text NOT NULL,
  -- Wallet and temporary accounts get a placeholder ending in .invalid.
  email          text NOT NULL UNIQUE,
  email_verified boolean NOT NULL DEFAULT false,
  image          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  handle         text UNIQUE,
  role           text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  is_temporary   boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS sessions (
  id         text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  token      text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL,
  ip_address text,
  user_agent text,
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);

-- Google and Apple sign-ins.
CREATE TABLE IF NOT EXISTS accounts (
  id                       text PRIMARY KEY,
  account_id               text NOT NULL,
  provider_id              text NOT NULL,
  user_id                  text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  access_token             text,
  refresh_token            text,
  id_token                 text,
  access_token_expires_at  timestamptz,
  refresh_token_expires_at timestamptz,
  scope                    text,
  password                 text,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL,
  UNIQUE (provider_id, account_id)
);
CREATE INDEX IF NOT EXISTS accounts_user_id_idx ON accounts (user_id);

-- One-time values: email codes (hashed), OAuth state, passkey challenges,
-- wallet sign-in nonces and account joins.
CREATE TABLE IF NOT EXISTS verifications (
  id         text PRIMARY KEY,
  identifier text NOT NULL,
  value      text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS verifications_identifier_idx ON verifications (identifier);
CREATE INDEX IF NOT EXISTS verifications_expires_at_idx ON verifications (expires_at);

CREATE TABLE IF NOT EXISTS passkeys (
  id            text PRIMARY KEY,
  name          text,
  public_key    text NOT NULL,
  user_id       text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id text NOT NULL,
  counter       integer NOT NULL,
  device_type   text NOT NULL,
  backed_up     boolean NOT NULL,
  transports    text,
  created_at    timestamptz,
  aaguid        text
);
CREATE INDEX IF NOT EXISTS passkeys_user_id_idx ON passkeys (user_id);
CREATE INDEX IF NOT EXISTS passkeys_credential_id_idx ON passkeys (credential_id);

-- Better Auth's short rate limits. last_request is milliseconds.
CREATE TABLE IF NOT EXISTS rate_limits (
  id           text PRIMARY KEY,
  key          text NOT NULL UNIQUE,
  count        integer NOT NULL,
  last_request bigint NOT NULL
);

-- Our hourly limits: one row per use, keyed by a hash.
CREATE TABLE IF NOT EXISTS auth_limit_hits (
  key text NOT NULL,
  at  timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_limit_hits_idx ON auth_limit_hits (key, at);

-- Wallets proven by a signature. A row exists only once verified.
CREATE TABLE IF NOT EXISTS wallets (
  address     text PRIMARY KEY,
  user_id     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_primary  boolean NOT NULL DEFAULT false,
  verified_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS wallets_user_id_idx ON wallets (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS wallets_one_primary_idx ON wallets (user_id) WHERE is_primary;

-- One-time claim links. Only the hash of the code is stored.
CREATE TABLE IF NOT EXISTS handoffs (
  code_hash      char(64) PRIMARY KEY,
  clip_id        uuid NOT NULL REFERENCES clips(id),
  user_id        text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  wallet_address text,
  expires_at     timestamptz NOT NULL,
  used_at        timestamptz
);
CREATE INDEX IF NOT EXISTS handoffs_clip_id_idx ON handoffs (clip_id);

-- Also added by migration 004, so either may run first.
ALTER TABLE clips ADD COLUMN IF NOT EXISTS user_id text;
ALTER TABLE clips ADD COLUMN IF NOT EXISTS title_source text;
-- Set when the owner deletes a clip. The row stays, with the file fingerprints,
-- so the same file cannot be paid twice.
ALTER TABLE clips ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
CREATE INDEX IF NOT EXISTS clips_user_id_idx ON clips (user_id, created_at DESC);
