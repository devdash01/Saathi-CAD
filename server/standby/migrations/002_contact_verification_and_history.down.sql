-- Saathi Standby — Real Contacts, Verification & Delivery Diagnostics (DOWN)
-- SQLite rebuilds safely via DROP INDEX (columns are nullable and ignored by 001 queries).

DROP INDEX IF EXISTS idx_standby_sessions_owner_created;
