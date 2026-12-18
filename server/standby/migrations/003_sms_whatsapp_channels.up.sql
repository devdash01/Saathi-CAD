-- Saathi Standby — Add SMS & WhatsApp channel support (UP)
-- SQLite requires table rebuild to widen CHECK constraints while preserving all rows.

PRAGMA foreign_keys = OFF;

-- 1. standby_contacts
CREATE TABLE standby_contacts_v2 (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('sms', 'whatsapp', 'email', 'simulated_inbox')),
  destination TEXT NOT NULL,
  is_verified INTEGER NOT NULL DEFAULT 0 CHECK (is_verified IN (0, 1)),
  is_demo_allowlisted INTEGER NOT NULL DEFAULT 0 CHECK (is_demo_allowlisted IN (0, 1)),
  verification_code_hash TEXT,
  verification_expires_at_utc TEXT,
  verified_at_utc TEXT,
  created_at_utc TEXT NOT NULL
);

INSERT INTO standby_contacts_v2 (
  id, owner_user_id, display_name, channel, destination,
  is_verified, is_demo_allowlisted, verification_code_hash,
  verification_expires_at_utc, verified_at_utc, created_at_utc
)
SELECT
  id, owner_user_id, display_name, channel, destination,
  is_verified, is_demo_allowlisted, verification_code_hash,
  verification_expires_at_utc, verified_at_utc, created_at_utc
FROM standby_contacts;

DROP TABLE standby_contacts;
ALTER TABLE standby_contacts_v2 RENAME TO standby_contacts;

CREATE INDEX IF NOT EXISTS idx_standby_contacts_owner
  ON standby_contacts(owner_user_id);

-- 2. standby_sessions
CREATE TABLE standby_sessions_v2 (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  contact_display_name TEXT NOT NULL,
  contact_channel TEXT NOT NULL CHECK (contact_channel IN ('sms', 'whatsapp', 'email', 'simulated_inbox')),
  contact_destination TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('ACTIVE', 'CHECKED_IN', 'ENDED', 'MISSED')),
  deadline_utc TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL,
  resolved_at_utc TEXT,
  allow_callback INTEGER NOT NULL DEFAULT 0 CHECK (allow_callback IN (0, 1)),
  next_step_code TEXT NOT NULL,
  next_step_text TEXT NOT NULL,
  share_location INTEGER NOT NULL DEFAULT 0 CHECK (share_location IN (0, 1)),
  location_lat REAL,
  location_lon REAL,
  location_accuracy_m REAL,
  location_label TEXT,
  location_captured_at_utc TEXT,
  recipient_token_hash TEXT UNIQUE,
  recipient_token_expires_at_utc TEXT,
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
  delivery_error TEXT,
  provider_accepted_at_utc TEXT,
  acknowledged_at_utc TEXT,
  acknowledgment_count INTEGER NOT NULL DEFAULT 0,
  purged_at_utc TEXT
);

INSERT INTO standby_sessions_v2 (
  id, owner_user_id, contact_id, contact_display_name, contact_channel, contact_destination,
  state, deadline_utc, created_at_utc, updated_at_utc, resolved_at_utc,
  allow_callback, next_step_code, next_step_text,
  share_location, location_lat, location_lon, location_accuracy_m, location_label, location_captured_at_utc,
  recipient_token_hash, recipient_token_expires_at_utc,
  delivery_state, delivery_channel, delivery_mode, delivery_error, provider_accepted_at_utc,
  acknowledged_at_utc, acknowledgment_count, purged_at_utc
)
SELECT
  id, owner_user_id, contact_id, contact_display_name, contact_channel, contact_destination,
  state, deadline_utc, created_at_utc, updated_at_utc, resolved_at_utc,
  allow_callback, next_step_code, next_step_text,
  share_location, location_lat, location_lon, location_accuracy_m, location_label, location_captured_at_utc,
  recipient_token_hash, recipient_token_expires_at_utc,
  delivery_state, delivery_channel, delivery_mode, delivery_error, provider_accepted_at_utc,
  acknowledged_at_utc, acknowledgment_count, purged_at_utc
FROM standby_sessions;

DROP TABLE standby_sessions;
ALTER TABLE standby_sessions_v2 RENAME TO standby_sessions;

CREATE UNIQUE INDEX IF NOT EXISTS idx_standby_one_active_per_user
  ON standby_sessions(owner_user_id)
  WHERE state = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_standby_sessions_due
  ON standby_sessions(state, deadline_utc);

CREATE INDEX IF NOT EXISTS idx_standby_sessions_token_hash
  ON standby_sessions(recipient_token_hash);

CREATE INDEX IF NOT EXISTS idx_standby_sessions_owner_created
  ON standby_sessions(owner_user_id, created_at_utc DESC);

-- 3. standby_outbox
CREATE TABLE standby_outbox_v2 (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  channel TEXT NOT NULL CHECK (channel IN ('sms', 'whatsapp', 'email', 'simulated_inbox')),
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

INSERT INTO standby_outbox_v2 (
  id, session_id, idempotency_key, channel, delivery_mode, status,
  attempt_count, max_attempts, next_attempt_at_utc, locked_until_utc,
  provider_message_id, last_error, payload_json, created_at_utc, updated_at_utc, sent_at_utc
)
SELECT
  id, session_id, idempotency_key, channel, delivery_mode, status,
  attempt_count, max_attempts, next_attempt_at_utc, locked_until_utc,
  provider_message_id, last_error, payload_json, created_at_utc, updated_at_utc, sent_at_utc
FROM standby_outbox;

DROP TABLE standby_outbox;
ALTER TABLE standby_outbox_v2 RENAME TO standby_outbox;

CREATE INDEX IF NOT EXISTS idx_standby_outbox_pending
  ON standby_outbox(status, next_attempt_at_utc);

PRAGMA foreign_keys = ON;
