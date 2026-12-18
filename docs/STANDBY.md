# Saathi Standby — Setup, Architecture & Demo Guide

Saathi Standby is an opt-in timed check-in. Once Saathi's server confirms a session is active, the deadline continues running on the server even if the user closes the app, goes offline, or powers off her phone.

**Safety boundaries**
- Standby does not detect assaults, replace SOS, or guarantee a response.
- It sends nothing if the user never armed it.
- It never calls or messages the user automatically, plays an alarm, or dispatches emergency services.
- Existing SOS and operator CAD workflows are unchanged.

## Local Development

Run the Standby backend + worker and the Vite frontend together:

```bash
# 1. Run reversible DB migrations (also seeds demo allow-listed contacts)
npm run standby:migrate

# 2. Start Standby API + embedded durable worker (http://127.0.0.1:8787)
npm run standby:server

# 3. Start Vite dev server (proxies /api/standby to 127.0.0.1:8787)
npm run dev
```

To run the worker as a separate process or cron trigger:

```bash
# Continuous worker
npm run standby:worker

# Single cron tick
node server/standby/worker.mjs --once
```

## Reversible Migrations

Migrations live in `server/standby/migrations/`:
- `001_initial_standby.up.sql`
- `001_initial_standby.down.sql`

```bash
node server/standby/migrate.mjs up
node server/standby/migrate.mjs status
node server/standby/migrate.mjs down
```

## Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `STANDBY_PORT` | `8787` | HTTP port for the Standby server |
| `STANDBY_HOST` | `127.0.0.1` | Bind host (`0.0.0.0` in containers) |
| `STANDBY_DB_PATH` | `server/standby/data/standby.sqlite` | Persistent SQLite file path |
| `STANDBY_DEMO_MODE` | `true` | Enables demo identity, allow-listed fictional contacts, and simulated inbox |
| `STANDBY_DELIVERY_MODE` | `auto` | `auto`, `simulated`, or `resend` (`live`) |
| `STANDBY_PUBLIC_BASE_URL` | `http://127.0.0.1:5173` | Public base URL used in recipient links (`/standby/r/<token>`) |
| `STANDBY_WORKER_INTERVAL_MS` | `2000` | Embedded worker tick interval (ms) |
| `STANDBY_WORKER_SECRET` | _(empty)_ | Secret required for `POST /api/standby/internal/tick` |
| `STANDBY_RECIPIENT_TOKEN_TTL_HOURS` | `24` | Expiry window for scoped recipient links |
| `STANDBY_RETENTION_DAYS` | `7` | Retention before purging expired tokens, snapshots, and simulated inbox records |
| `STANDBY_MIN_DEADLINE_SECONDS` | `10` (demo) / `60` | Minimum allowed deadline duration |
| `STANDBY_MAX_DEADLINE_HOURS` | `24` | Maximum allowed deadline duration |
| `STANDBY_MAX_OUTBOX_ATTEMPTS` | `5` | Max delivery retries before `DELIVERY_FAILED` |
| `STANDBY_ALLOWED_ORIGINS` | `http://127.0.0.1:5173,http://localhost:5173` | Comma-separated CORS origins |
| `RESEND_API_KEY` | _(empty)_ | Optional Resend API key for real test email delivery |
| `RESEND_FROM_EMAIL` | _(empty)_ | Verified sender address for Resend |
| `STANDBY_ALLOWED_RECIPIENTS` | _(empty)_ | Comma-separated allow-list of emails permitted for live test delivery |
| `VITE_STANDBY_API_BASE` | _(empty = same-origin proxy)_ | Set on Vercel when frontend calls an external Standby backend |

## Delivery Channel (Honest Mode Reporting)

- **Default in this repo (no credentials configured):** `simulated` mode. Alerts are written durably into the `standby_simulated_inbox` SQLite table and clearly labelled **Simulated Inbox (Demo Only — Not Real Email/SMS)**.
- **Optional real test email:** Set `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, and `STANDBY_ALLOWED_RECIPIENTS`. The delivery adapter sends to allow-listed addresses using Resend's `Idempotency-Key` header (`standby-missed:<sessionId>`). Note: Resend's idempotency window is bounded by the provider; the persistent outbox (`idempotency_key UNIQUE`) prevents duplicate logical alerts on our side. Because no delivery-webhook receiver is wired yet, live emails stop at `ACCEPTED_BY_PROVIDER` until acknowledged by the contact (`ACKNOWLEDGED_BY_CONTACT`).

## Deployment & Scheduler Setup

Because Vercel static hosting (`dist/`) cannot host a persistent SQLite database or continuous timer:
1. Deploy the Standby API + worker (`server/standby/server.mjs`) on a persistent Node.js 24+ host (e.g. Railway, Render, Fly.io, or a VM with a persistent volume for `STANDBY_DB_PATH`).
2. Or run `node server/standby/worker.mjs --once` / call `POST /api/standby/internal/tick` with header `X-Worker-Secret: <STANDBY_WORKER_SECRET>` from a platform cron job.
3. Deploy the Vite frontend to Vercel with `VITE_STANDBY_API_BASE` pointing to the Standby backend URL and `STANDBY_ALLOWED_ORIGINS` including the Vercel origin.
4. For production multi-instance scale, replace the in-memory sliding-window rate limiter and SQLite file with Redis + PostgreSQL (keeping the same transactional `UPDATE ... WHERE state = 'ACTIVE' AND deadline_utc ...` and outbox invariants).

## Retention & Privacy

- Scoped recipient tokens are generated with 256-bit randomness (`crypto.randomBytes(32)`) and stored **only as SHA-256 hashes**.
- Notification previews never include private instructions, location coordinates, or phone numbers.
- Logs never print tokens, email addresses, phone numbers, or coordinates.
- Location sharing is **off by default** and, when enabled, stores a single timestamped snapshot (never live tracking).
- `runRetentionCleanup` purges expired recipient token hashes, location snapshots, and old simulated inbox records after `STANDBY_RETENTION_DAYS` (default: 7 days).

## Two-Device Demo Walkthrough

1. Start the Standby server (`npm run standby:server`) and frontend (`npm run dev`).
2. On **Device A** (citizen phone view), scroll below **Emergency Contacts** to **Planned check-in → Saathi Standby**.
3. Choose **1 min (Demo)**, keep **Do not call this phone** selected, keep location **off**, choose a short next step, review **"What your contact will see"**, and tap **Start Standby**.
4. Wait until the server confirms **Active** with **"Your contact can still be notified if this phone goes offline."**
5. Switch Device A to **airplane mode** and close the app/tab.
6. After 1 minute passes, the durable server worker detects the overdue session, writes the privacy-safe alert into the **Simulated Inbox** (or sends a real test email if Resend is configured), and creates the expiring `/standby/r/<token>` link.
7. On **Device B**, open **Open Demo Simulated Inbox** → **Open Recipient View** (or open `/standby/r/<token>` directly). Notice there is **no call shortcut** and the GET request does **not** acknowledge receipt.
8. Tap **Acknowledge receipt**. Confirm the message: **"Receipt acknowledged. This doesn’t mean help has arrived."**
9. Reconnect **Device A** and reopen Standby. Verify it shows **Missed** / **Acknowledged by contact** (and explicitly notes that this does **not** confirm safety).
