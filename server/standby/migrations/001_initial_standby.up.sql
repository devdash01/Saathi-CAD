-- Saathi Standby — Initial Schema (Reversible UP Migration)
-- All timestamps are stored as ISO-8601 UTC strings (e.g. '2026-12-19T00:00:00.000Z').

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS standby_contacts (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'simulated_inbox')),
  destination TEXT NOT NULL,
  is_verified INTEGER NOT NULL DEFAULT 0 CHECK (is_verified IN (0, 1)),
  is_demo_allowlisted INTEGER NOT NULL DEFAULT 0 CHECK (is_demo_allowlisted IN (0, 1)),
  created_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_standby_contacts_owner
  ON standby_contacts(owner_user_id);

CREATE TABLE IF NOT EXISTS standby_sessions (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  contact_display_name TEXT NOT NULL,
  contact_channel TEXT NOT NULL CHECK (contact_channel IN ('email', 'simulated_inbox')),
  contact_destination TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('ACTIVE', 'CHECKED_IN', 'ENDED', 'MISSED')),
  deadline_utc TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL,
  resolved_at_utc TEXT,
  -- Explicit consent choices
  allow_callback INTEGER NOT NULL DEFAULT 0 CHECK (allow_callback IN (0, 1)),
  next_step_code TEXT NOT NULL,
  next_step_text TEXT NOT NULL,
  share_location INTEGER NOT NULL DEFAULT 0 CHECK (share_location IN (0, 1)),
  location_lat REAL,
  location_lon REAL,
  location_accuracy_m REAL,
  location_label TEXT,
  location_captured_at_utc TEXT,
  -- Scoped recipient link (store hash only, never plaintext token)
  recipient_token_hash TEXT UNIQUE,
  recipient_token_expires_at_utc TEXT,
  -- Delivery & acknowledgment tracking (kept separate from session state)
  delivery_state TEXT NOT NULL DEFAULT 'NOT_QUEUED' CHECK (
    delivery_state IN (
      'NOT_QUEUED',
      'QUEUED',
      'ACCEPTED_BY_PROVIDER',
      'DELIVERY_CONFIRMED',
      'DELIVERY_FAILED',
      'ACKNOWLEDGED_BY_CONTACT'
    )
  ),
  delivery_channel TEXT,
  delivery_mode TEXT CHECK (delivery_mode IN ('live', 'simulated')),
  acknowledged_at_utc TEXT,
  acknowledgment_count INTEGER NOT NULL DEFAULT 0,
  -- Retention cleanup marker
  purged_at_utc TEXT,
  FOREIGN KEY (contact_id) REFERENCES standby_contacts(id)
);

-- MVP invariant: at most one ACTIVE Standby session per user
CREATE UNIQUE INDEX IF NOT EXISTS idx_standby_one_active_per_user
  ON standby_sessions(owner_user_id)
  WHERE state = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_standby_sessions_due
  ON standby_sessions(state, deadline_utc);

CREATE INDEX IF NOT EXISTS idx_standby_sessions_token_hash
  ON standby_sessions(recipient_token_hash);

-- Persistent transactional outbox for reliable, idempotent alert delivery
CREATE TABLE IF NOT EXISTS standby_outbox (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'simulated_inbox')),
  delivery_mode TEXT NOT NULL CHECK (delivery_mode IN ('live', 'simulated')),
  status TEXT NOT NULL CHECK (
    status IN ('QUEUED', 'SENDING', 'ACCEPTED', 'DELIVERED', 'FAILED')
  ),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  next_attempt_at_utc TEXT NOT NULL,
  locked_until_utc TEXT,
  provider_message_id TEXT,
  last_error TEXT,
  payload_json TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL,
  sent_at_utc TEXT,
  FOREIGN KEY (session_id) REFERENCES standby_sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_standby_outbox_pending
  ON standby_outbox(status, next_attempt_at_utc);

-- Clearly labelled simulated inbox for demo environments without real email/SMS credentials
CREATE TABLE IF NOT EXISTS standby_simulated_inbox (
  id TEXT PRIMARY KEY,
  outbox_id TEXT NOT NULL UNIQUE,
  session_id TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  recipient_destination_masked TEXT NOT NULL,
  preview_subject TEXT NOT NULL,
  preview_body TEXT NOT NULL,
  recipient_path TEXT NOT NULL,
  received_at_utc TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES standby_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (outbox_id) REFERENCES standby_outbox(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_standby_sim_inbox_received
  ON standby_simulated_inbox(received_at_utc DESC);
