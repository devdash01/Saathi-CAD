import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

export function openStandbyDb(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');
  return db;
}

export function runMigrationsUp(db, nowUtc = new Date().toISOString()) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at_utc TEXT NOT NULL
    );
  `);

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.up.sql'))
    .sort();

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all();
  const applied = new Set(appliedRows.map((r) => r.version));

  const appliedNow = [];
  for (const file of files) {
    const version = file.replace(/\.up\.sql$/, '');
    if (applied.has(version)) continue;

    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at_utc) VALUES (?, ?)').run(
        version,
        nowUtc
      );
      db.exec('COMMIT;');
      appliedNow.push(version);
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }
  return appliedNow;
}

export function runMigrationsDown(db) {
  const tableExists = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'")
    .get();
  if (!tableExists) return [];

  const rows = db
    .prepare('SELECT version FROM schema_migrations ORDER BY version DESC')
    .all();

  const reverted = [];
  for (const row of rows) {
    const downFile = path.join(MIGRATIONS_DIR, `${row.version}.down.sql`);
    if (!fs.existsSync(downFile)) {
      throw new Error(`Missing down migration file for version ${row.version}`);
    }
    const sql = fs.readFileSync(downFile, 'utf8');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(sql);
      db.prepare('DELETE FROM schema_migrations WHERE version = ?').run(row.version);
      db.exec('COMMIT;');
      reverted.push(row.version);
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }
  return reverted;
}

export function seedDemoContacts(db, config, nowUtc = new Date().toISOString()) {
  if (!config.demoMode) return;

  const insert = db.prepare(`
    INSERT OR IGNORE INTO standby_contacts (
      id, owner_user_id, display_name, channel, destination,
      is_verified, is_demo_allowlisted, created_at_utc
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Fictional demo recipient allow-listed for safe testing
  insert.run(
    'demo-contact-meera',
    config.demoUserId,
    'Meera Nair (Team Demo Contact)',
    config.deliveryMode === 'live' && config.allowedRecipients[0] ? 'email' : 'simulated_inbox',
    config.deliveryMode === 'live' && config.allowedRecipients[0]
      ? config.allowedRecipients[0]
      : 'meera.demo@example.invalid',
    1,
    1,
    nowUtc
  );

  insert.run(
    'demo-contact-kabir',
    config.demoUserId,
    'Kabir Verma (Team Demo Contact)',
    'simulated_inbox',
    'kabir.demo@example.invalid',
    1,
    1,
    nowUtc
  );
}
