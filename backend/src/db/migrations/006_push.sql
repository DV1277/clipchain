-- Notifications (web push). Add only.

-- One row per browser that asked for notifications. The endpoint is the address
-- at the browser maker's push service, and works like a password: it is never
-- logged or shown.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint   text NOT NULL UNIQUE,
  p256dh     text NOT NULL,
  auth       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_ok_at timestamptz
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions (user_id, created_at);

-- The three switches, per account. No row means all three are on.
CREATE TABLE IF NOT EXISTS push_settings (
  user_id     text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  score_ready boolean NOT NULL DEFAULT true,
  decided     boolean NOT NULL DEFAULT true,
  bounty_sent boolean NOT NULL DEFAULT true
);

-- Written in the same transaction as the event it reports, and sent by the
-- process that runs the pipeline. It names the clip, not the account: who owns
-- the clip is read when it is sent, so signing in between changes nothing.
CREATE TABLE IF NOT EXISTS notification_outbox (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clip_id      uuid NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('score_ready', 'decided', 'bounty_sent')),
  created_at   timestamptz NOT NULL,
  attempts     integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  done_at      timestamptz,
  UNIQUE (clip_id, kind)
);
CREATE INDEX IF NOT EXISTS notification_outbox_waiting_idx ON notification_outbox (id) WHERE done_at IS NULL;
