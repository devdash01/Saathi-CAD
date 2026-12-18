-- Saathi Standby — Real Contacts, Verification & Delivery Diagnostics (UP)

ALTER TABLE standby_contacts ADD COLUMN verification_code_hash TEXT;
ALTER TABLE standby_contacts ADD COLUMN verification_expires_at_utc TEXT;
ALTER TABLE standby_contacts ADD COLUMN verified_at_utc TEXT;

ALTER TABLE standby_sessions ADD COLUMN delivery_error TEXT;
ALTER TABLE standby_sessions ADD COLUMN provider_accepted_at_utc TEXT;

CREATE INDEX IF NOT EXISTS idx_standby_sessions_owner_created
  ON standby_sessions(owner_user_id, created_at_utc DESC);
