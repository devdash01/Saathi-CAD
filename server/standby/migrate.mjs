import { loadStandbyConfig } from './config.mjs';
import { openStandbyDb, runMigrationsUp, runMigrationsDown, seedDemoContacts } from './db.mjs';

const action = process.argv[2] || 'up';
const config = loadStandbyConfig();
const db = openStandbyDb(config.dbPath);

try {
  if (action === 'up') {
    const applied = runMigrationsUp(db);
    seedDemoContacts(db, config);
    console.log(
      JSON.stringify({
        ok: true,
        action: 'up',
        applied,
        dbPath: config.dbPath
      })
    );
  } else if (action === 'down') {
    const reverted = runMigrationsDown(db);
    console.log(
      JSON.stringify({
        ok: true,
        action: 'down',
        reverted,
        dbPath: config.dbPath
      })
    );
  } else if (action === 'status') {
    const tableExists = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'")
      .get();
    const migrations = tableExists
      ? db.prepare('SELECT version, applied_at_utc FROM schema_migrations ORDER BY version ASC').all()
      : [];
    console.log(JSON.stringify({ ok: true, action: 'status', migrations, dbPath: config.dbPath }));
  } else {
    console.error(`Unknown migration action: ${action}. Use: up | down | status`);
    process.exitCode = 1;
  }
} finally {
  db.close();
}
