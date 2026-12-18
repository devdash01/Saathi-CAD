import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadStandbyConfig } from './config.mjs';
import { openStandbyDb, runMigrationsUp, runMigrationsDown, seedDemoContacts } from './db.mjs';
import {
  createStandbySession,
  checkInStandbySession,
  endStandbySession,
  createStandbyContact,
  verifyStandbyContact,
  deleteStandbyContact,
  getStandbyBootstrap,
  enqueueOverdueSessions,
  processOutboxBatch,
  runStandbyWorkerTick,
  getRecipientView,
  acknowledgeRecipientLink,
  listSimulatedInbox,
  getSessionByIdForUser,
  runRetentionCleanup,
  StandbyError
} from './service.mjs';
import { createStandbyServer } from './server.mjs';

function makeTestEnv() {
  const config = loadStandbyConfig({
    STANDBY_DEMO_MODE: 'true',
    STANDBY_MIN_DEADLINE_SECONDS: '10',
    STANDBY_DELIVERY_MODE: 'simulated',
    STANDBY_PUBLIC_BASE_URL: 'http://127.0.0.1:5173',
    STANDBY_RETENTION_DAYS: '7',
    STANDBY_MAX_OUTBOX_ATTEMPTS: '3'
  });
  const db = openStandbyDb(':memory:');
  runMigrationsUp(db);
  seedDemoContacts(db, config);
  return { db, config };
}

test('migrations are reversible (up -> down -> up)', () => {
  const db = openStandbyDb(':memory:');
  const applied = runMigrationsUp(db);
  assert.deepEqual(applied, [
    '001_initial_standby',
    '002_contact_verification_and_history',
    '003_sms_whatsapp_channels'
  ]);

  const reverted = runMigrationsDown(db);
  assert.deepEqual(reverted, [
    '003_sms_whatsapp_channels',
    '002_contact_verification_and_history',
    '001_initial_standby'
  ]);

  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'standby_%'")
    .all();
  assert.equal(tables.length, 0);

  const reapplied = runMigrationsUp(db);
  assert.deepEqual(reapplied, [
    '001_initial_standby',
    '002_contact_verification_and_history',
    '003_sms_whatsapp_channels'
  ]);
  db.close();
});

test('defaults to Do not call this phone and share no location, enforces one active session', () => {
  const { db, config } = makeTestEnv();
  const t0 = new Date('2026-12-19T12:00:00.000Z');

  const session = createStandbySession(
    db,
    config,
    config.demoUserId,
    { contactId: 'demo-contact-meera', durationSeconds: 60 },
    t0
  );

  assert.equal(session.state, 'ACTIVE');
  assert.equal(session.consent.allowCallback, false);
  assert.equal(session.consent.shareLocation, false);
  assert.equal(session.consent.locationSnapshot, null);
  assert.equal(session.delivery.state, 'NOT_QUEUED');

  // Cannot arm a second active session for the same user
  assert.throws(
    () =>
      createStandbySession(
        db,
        config,
        config.demoUserId,
        { contactId: 'demo-contact-meera', durationSeconds: 60 },
        t0
      ),
    (err) => err instanceof StandbyError && err.code === 'ACTIVE_SESSION_EXISTS'
  );
  db.close();
});

test('check-in before expiry prevents alert and leaves outbox empty', async () => {
  const { db, config } = makeTestEnv();
  const t0 = new Date('2026-12-19T12:00:00.000Z');
  const session = createStandbySession(
    db,
    config,
    config.demoUserId,
    { contactId: 'demo-contact-meera', durationSeconds: 60 },
    t0
  );

  const checkedIn = checkInStandbySession(
    db,
    config,
    config.demoUserId,
    session.id,
    new Date('2026-12-19T12:00:30.000Z')
  );
  assert.equal(checkedIn.session.state, 'CHECKED_IN');

  // Even after deadline passes, worker must not send anything
  const tick = await runStandbyWorkerTick(db, config, {
    nowDate: new Date('2026-12-19T12:05:00.000Z')
  });
  assert.equal(tick.enqueued.length, 0);
  assert.equal(listSimulatedInbox(db).length, 0);
  db.close();
});

test('cancellation (end) before expiry prevents alert', async () => {
  const { db, config } = makeTestEnv();
  const t0 = new Date('2026-12-19T12:00:00.000Z');
  const session = createStandbySession(
    db,
    config,
    config.demoUserId,
    { contactId: 'demo-contact-meera', durationSeconds: 60 },
    t0
  );

  const ended = endStandbySession(
    db,
    config,
    config.demoUserId,
    session.id,
    new Date('2026-12-19T12:00:20.000Z')
  );
  assert.equal(ended.session.state, 'ENDED');

  const tick = await runStandbyWorkerTick(db, config, {
    nowDate: new Date('2026-12-19T12:05:00.000Z')
  });
  assert.equal(tick.enqueued.length, 0);
  assert.equal(listSimulatedInbox(db).length, 0);
  db.close();
});

test('late check-in after deadline is refused and does not falsely confirm', () => {
  const { db, config } = makeTestEnv();
  const t0 = new Date('2026-12-19T12:00:00.000Z');
  const session = createStandbySession(
    db,
    config,
    config.demoUserId,
    { contactId: 'demo-contact-meera', durationSeconds: 60 },
    t0
  );

  assert.throws(
    () =>
      checkInStandbySession(
        db,
        config,
        config.demoUserId,
        session.id,
        new Date('2026-12-19T12:01:05.000Z')
      ),
    (err) => err instanceof StandbyError && err.code === 'DEADLINE_PASSED'
  );
  db.close();
});

test('worker restart processes overdue session durably and duplicate runs do not duplicate alerts', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-standby-test-'));
  const dbPath = path.join(tmpDir, 'standby.sqlite');
  const config = loadStandbyConfig({
    STANDBY_DB_PATH: dbPath,
    STANDBY_DEMO_MODE: 'true',
    STANDBY_DELIVERY_MODE: 'simulated',
    STANDBY_MIN_DEADLINE_SECONDS: '10'
  });

  // Boot 1: user arms Standby and server exits before deadline
  let db = openStandbyDb(dbPath);
  runMigrationsUp(db);
  seedDemoContacts(db, config);
  const t0 = new Date('2026-12-19T12:00:00.000Z');
  const session = createStandbySession(
    db,
    config,
    config.demoUserId,
    {
      contactId: 'demo-contact-meera',
      durationSeconds: 30,
      allowCallback: false,
      nextStepCode: 'custom',
      nextStepText: 'Send a normal text: reached home?'
    },
    t0
  );
  db.close();

  // Boot 2: server restarts after deadline has passed
  db = openStandbyDb(dbPath);
  const tAfter = new Date('2026-12-19T12:02:00.000Z');
  const tick1 = await runStandbyWorkerTick(db, config, { nowDate: tAfter });
  const tick2 = await runStandbyWorkerTick(db, config, { nowDate: tAfter });

  assert.equal(tick1.enqueued.length, 1);
  assert.equal(tick1.processed.length, 1);
  assert.equal(tick2.enqueued.length, 0);
  assert.equal(tick2.processed.length, 0);

  const inbox = listSimulatedInbox(db);
  assert.equal(inbox.length, 1);
  // Privacy check: notification preview must NOT contain custom private instruction
  assert.ok(!inbox[0].previewBody.includes('reached home?'));
  assert.ok(inbox[0].previewBody.includes('/standby/r/'));

  const refreshed = getSessionByIdForUser(db, config, config.demoUserId, session.id);
  assert.equal(refreshed.state, 'MISSED');
  assert.equal(refreshed.delivery.state, 'DELIVERY_CONFIRMED');
  assert.equal(refreshed.consent.allowCallback, false);
  assert.equal(refreshed.consent.nextStepText, 'Send a normal text: reached home?');

  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('atomic expiry vs check-in race never produces both check-in and alert', () => {
  const { db, config } = makeTestEnv();
  const t0 = new Date('2026-12-19T12:00:00.000Z');
  const session = createStandbySession(
    db,
    config,
    config.demoUserId,
    { contactId: 'demo-contact-meera', durationSeconds: 60 },
    t0
  );

  const atDeadline = new Date('2026-12-19T12:01:00.000Z');
  const enqueued = enqueueOverdueSessions(db, config, atDeadline);
  assert.equal(enqueued.length, 1);

  assert.throws(
    () => checkInStandbySession(db, config, config.demoUserId, session.id, atDeadline),
    (err) => err instanceof StandbyError && err.code === 'ALREADY_MISSED'
  );
  db.close();
});

test('provider failure retries with backoff and marks DELIVERY_FAILED after max attempts', async () => {
  const { db, config } = makeTestEnv();
  const t0 = new Date('2026-12-19T12:00:00.000Z');
  const session = createStandbySession(
    db,
    config,
    config.demoUserId,
    { contactId: 'demo-contact-meera', durationSeconds: 30 },
    t0
  );

  const t1 = new Date('2026-12-19T12:01:00.000Z');
  enqueueOverdueSessions(db, config, t1);

  let attempts = 0;
  const failingDeliver = async () => {
    attempts += 1;
    throw new Error('Temporary 503 outage');
  };

  // Attempt 1 -> retry scheduled
  const r1 = await processOutboxBatch(db, config, { nowDate: t1, deliverFn: failingDeliver });
  assert.equal(r1[0].status, 'RETRY_SCHEDULED');
  assert.equal(getSessionByIdForUser(db, config, config.demoUserId, session.id).delivery.state, 'QUEUED');

  // Attempt 2 -> retry scheduled
  const r2 = await processOutboxBatch(db, config, {
    nowDate: new Date('2026-12-19T12:02:00.000Z'),
    deliverFn: failingDeliver
  });
  assert.equal(r2[0].status, 'RETRY_SCHEDULED');

  // Attempt 3 (max) -> permanent FAILED
  const r3 = await processOutboxBatch(db, config, {
    nowDate: new Date('2026-12-19T12:05:00.000Z'),
    deliverFn: failingDeliver
  });
  assert.equal(r3[0].status, 'FAILED');
  assert.equal(attempts, 3);
  assert.equal(
    getSessionByIdForUser(db, config, config.demoUserId, session.id).delivery.state,
    'DELIVERY_FAILED'
  );
  db.close();
});

test('GET recipient link never acknowledges; invalid/expired links fail; duplicate ack is idempotent', async () => {
  const { db, config } = makeTestEnv();
  const t0 = new Date('2026-12-19T12:00:00.000Z');
  const session = createStandbySession(
    db,
    config,
    config.demoUserId,
    { contactId: 'demo-contact-meera', durationSeconds: 30, allowCallback: false },
    t0
  );

  await runStandbyWorkerTick(db, config, { nowDate: new Date('2026-12-19T12:01:00.000Z') });
  const inbox = listSimulatedInbox(db);
  const token = inbox[0].recipientPath.split('/standby/r/')[1];

  // Wrong token
  assert.throws(
    () => getRecipientView(db, config, 'invalid_token_1234567890'),
    (err) => err instanceof StandbyError && err.code === 'INVALID_LINK'
  );

  // GET view must NOT acknowledge
  const view = getRecipientView(db, config, token, new Date('2026-12-19T12:02:00.000Z'));
  assert.equal(view.headline, 'Check-in missed. Safety unknown.');
  assert.equal(view.allowCallback, false);
  assert.equal(view.callbackInstruction, 'Do not call this phone');
  assert.equal(view.acknowledged, false);
  assert.equal(
    getSessionByIdForUser(db, config, config.demoUserId, session.id).delivery.state,
    'DELIVERY_CONFIRMED'
  );

  // Explicit POST ack
  const ack1 = acknowledgeRecipientLink(db, config, token, new Date('2026-12-19T12:02:10.000Z'));
  assert.equal(ack1.acknowledged, true);
  assert.equal(ack1.confirmationMessage, "Receipt acknowledged. This doesn't mean help has arrived.");

  // Duplicate ack is idempotent
  const ack2 = acknowledgeRecipientLink(db, config, token, new Date('2026-12-19T12:02:20.000Z'));
  assert.equal(ack2.acknowledgedAtUtc, ack1.acknowledgedAtUtc);
  const refreshed = getSessionByIdForUser(db, config, config.demoUserId, session.id);
  assert.equal(refreshed.delivery.state, 'ACKNOWLEDGED_BY_CONTACT');
  assert.equal(refreshed.delivery.acknowledgmentCount, 1);

  // Expired link (beyond 24h TTL)
  assert.throws(
    () => getRecipientView(db, config, token, new Date('2026-12-21T12:00:00.000Z')),
    (err) => err instanceof StandbyError && err.code === 'LINK_EXPIRED'
  );

  // Retention cleanup purges token hash and simulated inbox after retention window
  const cleanup = runRetentionCleanup(db, config, new Date('2026-12-30T12:00:00.000Z'));
  assert.equal(cleanup.purgedSessions, 1);
  assert.equal(cleanup.purgedInbox, 1);
  db.close();
});

test('full HTTP end-to-end Standby flow (arm -> expire -> inbox -> GET -> POST ack -> user sees ack)', async () => {
  const config = loadStandbyConfig({
    PORT: '0',
    STANDBY_PORT: '0',
    STANDBY_HOST: '127.0.0.1',
    STANDBY_DEMO_MODE: 'true',
    STANDBY_DELIVERY_MODE: 'simulated',
    STANDBY_MIN_DEADLINE_SECONDS: '5',
    STANDBY_WORKER_INTERVAL_MS: '500'
  });
  const db = openStandbyDb(':memory:');
  const app = createStandbyServer({ config, db, startWorker: false });
  await app.start();
  const { port } = app.server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const boot = await fetch(`${base}/api/standby/bootstrap`).then((r) => r.json());
    assert.equal(boot.deliveryMode, 'simulated');

    const createdRes = await fetch(`${base}/api/standby/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contactId: 'demo-contact-meera',
        durationSeconds: 10,
        allowCallback: false,
        nextStepCode: 'text_first',
        shareLocation: false
      })
    });
    assert.equal(createdRes.status, 201);
    const { session } = await createdRes.json();
    assert.equal(session.state, 'ACTIVE');

    // Simulate clock moving past deadline and worker ticking
    await runStandbyWorkerTick(db, config, {
      nowDate: new Date(Date.parse(session.deadlineUtc) + 1000)
    });

    const inbox = await fetch(`${base}/api/standby/demo-inbox`).then((r) => r.json());
    assert.equal(inbox.messages.length, 1);
    const token = inbox.messages[0].recipientPath.split('/standby/r/')[1];

    // Recipient GET
    const getRes = await fetch(`${base}/api/standby/recipient/${token}`);
    assert.equal(getRes.status, 200);
    const view = await getRes.json();
    assert.equal(view.acknowledged, false);
    assert.equal(view.callbackInstruction, 'Do not call this phone');

    // Recipient POST ack
    const ackRes = await fetch(`${base}/api/standby/recipient/${token}/ack`, { method: 'POST' });
    assert.equal(ackRes.status, 200);
    const ackView = await ackRes.json();
    assert.equal(ackView.acknowledged, true);

    // User reconnects and sees MISSED + ACKNOWLEDGED_BY_CONTACT
    const userView = await fetch(`${base}/api/standby/sessions/${session.id}`).then((r) => r.json());
    assert.equal(userView.session.state, 'MISSED');
    assert.equal(userView.session.delivery.state, 'ACKNOWLEDGED_BY_CONTACT');
  } finally {
    await app.stop();
    db.close();
  }
});

test('real contact CRUD, email verification code, per-user isolation, and history', async () => {
  const db = openStandbyDb(':memory:');
  runMigrationsUp(db);
  const sentEmails = [];
  const fakeFetch = async (_url, opts) => {
    sentEmails.push(JSON.parse(opts.body));
    return new Response(JSON.stringify({ id: 'resend-msg-1' }), { status: 200 });
  };
  const liveConfig = loadStandbyConfig({
    STANDBY_DEMO_MODE: 'false',
    STANDBY_DELIVERY_MODE: 'resend',
    RESEND_API_KEY: 're_test_key',
    RESEND_FROM_EMAIL: 'standby@example.com',
    STANDBY_MIN_DEADLINE_SECONDS: '60'
  });

  // User A adds an email contact -> triggers verification email with 6-digit code
  const added = await createStandbyContact(
    db,
    liveConfig,
    'user_a_1234',
    { displayName: 'Priya', email: 'priya@example.com', channel: 'email' },
    { fetchImpl: fakeFetch }
  );
  assert.equal(added.verificationRequired, true);
  assert.equal(added.contact.isVerified, false);
  assert.equal(sentEmails.length, 1);

  const codeMatch = sentEmails[0].text.match(/\b(\d{6})\b/);
  assert.ok(codeMatch, 'verification email should contain a 6-digit code');

  // Cannot arm before verifying contact
  assert.throws(
    () =>
      createStandbySession(db, liveConfig, 'user_a_1234', {
        contactId: added.contact.id,
        durationSeconds: 120
      }),
    (err) => err instanceof StandbyError && err.code === 'CONTACT_NOT_VERIFIED'
  );

  // Wrong code rejected, correct code verifies
  assert.throws(
    () => verifyStandbyContact(db, 'user_a_1234', added.contact.id, '000000'),
    (err) => err instanceof StandbyError && err.code === 'WRONG_CODE'
  );
  const verified = verifyStandbyContact(db, 'user_a_1234', added.contact.id, codeMatch[1]);
  assert.equal(verified.isVerified, true);

  // Per-user isolation: User B cannot see User A's contacts
  const bootB = getStandbyBootstrap(db, liveConfig, 'user_b_5678');
  assert.equal(bootB.contacts.length, 0);

  // Arm & check in -> appears in history
  const t0 = new Date('2026-12-19T12:00:00.000Z');
  const session = createStandbySession(
    db,
    liveConfig,
    'user_a_1234',
    { contactId: verified.id, durationSeconds: 120 },
    t0
  );
  checkInStandbySession(db, liveConfig, 'user_a_1234', session.id, new Date('2026-12-19T12:00:20.000Z'));

  const bootA = getStandbyBootstrap(db, liveConfig, 'user_a_1234');
  assert.equal(bootA.history.length, 1);
  assert.equal(bootA.history[0].state, 'CHECKED_IN');

  // Can delete contact after session is resolved
  const del = deleteStandbyContact(db, 'user_a_1234', verified.id);
  assert.equal(del.deleted, true);
  assert.equal(getStandbyBootstrap(db, liveConfig, 'user_a_1234').contacts.length, 0);
  db.close();
});

test('Twilio SMS and WhatsApp verification and missed alert delivery', async () => {
  const db = openStandbyDb(':memory:');
  runMigrationsUp(db);
  const calls = [];
  const fakeTwilioFetch = async (url, opts) => {
    const params = new URLSearchParams(opts.body);
    calls.push({ url, to: params.get('To'), from: params.get('From'), body: params.get('Body') });
    return new Response(JSON.stringify({ sid: `SM_test_${calls.length}` }), { status: 201 });
  };
  const twilioConfig = loadStandbyConfig({
    STANDBY_DEMO_MODE: 'false',
    STANDBY_DELIVERY_MODE: 'twilio',
    TWILIO_ACCOUNT_SID: 'ACtest123',
    TWILIO_AUTH_TOKEN: 'auth_token_test',
    TWILIO_SMS_FROM: '+15550001111',
    TWILIO_WHATSAPP_FROM: 'whatsapp:+14155238886',
    STANDBY_PUBLIC_BASE_URL: 'https://saathi-tawny-theta.vercel.app',
    STANDBY_MIN_DEADLINE_SECONDS: '60'
  });

  // Add WhatsApp contact with 10-digit Indian phone number (auto-normalized to +91)
  const waAdded = await createStandbyContact(
    db,
    twilioConfig,
    'user_wa_1234',
    { displayName: 'Asha', phone: '9876543210', channel: 'whatsapp' },
    { fetchImpl: fakeTwilioFetch }
  );
  assert.equal(waAdded.verificationRequired, true);
  assert.equal(calls[0].to, 'whatsapp:+919876543210');
  assert.equal(calls[0].from, 'whatsapp:+14155238886');
  const waCode = calls[0].body.match(/\b(\d{6})\b/)[1];
  verifyStandbyContact(db, 'user_wa_1234', waAdded.contact.id, waCode);

  const t0 = new Date('2026-12-19T12:00:00.000Z');
  const session = createStandbySession(
    db,
    twilioConfig,
    'user_wa_1234',
    { contactId: waAdded.contact.id, durationSeconds: 60 },
    t0
  );

  // Worker fires after deadline -> sends privacy-safe WhatsApp alert with recipient link
  await runStandbyWorkerTick(db, twilioConfig, {
    nowDate: new Date('2026-12-19T12:02:00.000Z'),
    fetchImpl: fakeTwilioFetch
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].to, 'whatsapp:+919876543210');
  assert.ok(calls[1].body.includes('https://saathi-tawny-theta.vercel.app/standby/r/'));
  const refreshed = getSessionByIdForUser(db, twilioConfig, 'user_wa_1234', session.id);
  assert.equal(refreshed.delivery.state, 'ACCEPTED_BY_PROVIDER');
  assert.equal(refreshed.delivery.channel, 'whatsapp');

  // Also verify SMS channel works
  const smsAdded = await createStandbyContact(
    db,
    twilioConfig,
    'user_sms_1234',
    { displayName: 'Riya', phone: '+919988776655', channel: 'sms' },
    { fetchImpl: fakeTwilioFetch }
  );
  assert.equal(calls[2].to, '+919988776655');
  assert.equal(calls[2].from, '+15550001111');
  assert.equal(smsAdded.contact.channel, 'sms');
  db.close();
});
