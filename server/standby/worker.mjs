import { loadStandbyConfig } from './config.mjs';
import { openStandbyDb, runMigrationsUp, seedDemoContacts } from './db.mjs';
import { runStandbyWorkerTick } from './service.mjs';

const once = process.argv.includes('--once');
const config = loadStandbyConfig();
const db = openStandbyDb(config.dbPath);

runMigrationsUp(db);
seedDemoContacts(db, config);

async function tick() {
  try {
    const result = await runStandbyWorkerTick(db, config);
    if (result.enqueued.length > 0 || result.processed.length > 0) {
      console.log(
        JSON.stringify({
          event: 'standby_worker_tick',
          enqueuedCount: result.enqueued.length,
          processedCount: result.processed.length,
          deliveryMode: config.deliveryMode
        })
      );
    }
  } catch (err) {
    console.error(JSON.stringify({ event: 'standby_worker_error', message: err.message }));
  }
}

if (once) {
  tick().finally(() => db.close());
} else {
  console.log(
    JSON.stringify({
      event: 'standby_worker_started',
      intervalMs: config.workerIntervalMs,
      deliveryMode: config.deliveryMode
    })
  );
  tick();
  const timer = setInterval(tick, config.workerIntervalMs);
  const shutdown = () => {
    clearInterval(timer);
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
