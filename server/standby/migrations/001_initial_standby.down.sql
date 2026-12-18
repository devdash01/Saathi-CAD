-- Saathi Standby — Initial Schema (Reversible DOWN Migration)

DROP INDEX IF EXISTS idx_standby_sim_inbox_received;
DROP TABLE IF EXISTS standby_simulated_inbox;

DROP INDEX IF EXISTS idx_standby_outbox_pending;
DROP TABLE IF EXISTS standby_outbox;

DROP INDEX IF EXISTS idx_standby_sessions_token_hash;
DROP INDEX IF EXISTS idx_standby_sessions_due;
DROP INDEX IF EXISTS idx_standby_one_active_per_user;
DROP TABLE IF EXISTS standby_sessions;

DROP INDEX IF EXISTS idx_standby_contacts_owner;
DROP TABLE IF EXISTS standby_contacts;
