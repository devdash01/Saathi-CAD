import crypto from 'node:crypto';
import {
  deliverOutboxItem,
  maskDestination,
  normalizePhoneE164,
  sendVerificationMessage
} from './delivery.mjs';

export const NEXT_STEP_PRESETS = [
  {
    code: 'text_first',
    label: 'Send a normal text message first',
    text: 'Send me a normal text message first and wait for my reply.'
  },
  {
    code: 'stay_available',
    label: 'Stay available and check again in 10 minutes',
    text: 'Please stay available and check again if you do not hear from me in 10 minutes.'
  },
  {
    code: 'contact_friend',
    label: 'Check in with my sister / flatmate instead',
    text: 'Check in with a trusted friend or flatmate who expects to hear from me.'
  },
  {
    code: 'custom',
    label: 'Write a short instruction',
    text: ''
  }
];

export const DELIVERY_STATES = {
  NOT_QUEUED: 'NOT_QUEUED',
  QUEUED: 'QUEUED',
  ACCEPTED_BY_PROVIDER: 'ACCEPTED_BY_PROVIDER',
  DELIVERY_CONFIRMED: 'DELIVERY_CONFIRMED',
  DELIVERY_FAILED: 'DELIVERY_FAILED',
  ACKNOWLEDGED_BY_CONTACT: 'ACKNOWLEDGED_BY_CONTACT'
};

export function hashRecipientToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function generateOpaqueToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export class StandbyError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/**
 * Simple in-memory sliding-window rate limiter (documented as single-instance MVP limit).
 */
export function createRateLimiter({ windowMs = 60_000, max = 30 } = {}) {
  const buckets = new Map();
  return function check(key, nowMs = Date.now()) {
    const cutoff = nowMs - windowMs;
    const list = (buckets.get(key) || []).filter((t) => t > cutoff);
    if (list.length >= max) {
      buckets.set(key, list);
      return false;
    }
    list.push(nowMs);
    buckets.set(key, list);
    return true;
  };
}

function formatSessionRow(row, config) {
  if (!row) return null;
  const isPurged = Boolean(row.purged_at_utc);
  return {
    id: row.id,
    state: row.state,
    deadlineUtc: row.deadline_utc,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
    resolvedAtUtc: row.resolved_at_utc,
    contact: {
      id: row.contact_id,
      displayName: row.contact_display_name,
      channel: row.contact_channel,
      destinationMasked: maskDestination(row.contact_destination)
    },
    consent: {
      allowCallback: Boolean(row.allow_callback),
      nextStepCode: row.next_step_code,
      nextStepText: row.next_step_text,
      shareLocation: Boolean(row.share_location),
      locationSnapshot:
        row.share_location && !isPurged && row.location_lat != null && row.location_lon != null
          ? {
              lat: row.location_lat,
              lon: row.location_lon,
              accuracyMeters: row.location_accuracy_m,
              label: row.location_label,
              capturedAtUtc: row.location_captured_at_utc
            }
          : null
    },
    delivery: {
      state: row.delivery_state,
      channel: row.delivery_channel || row.contact_channel,
      mode: row.delivery_mode || config.deliveryMode,
      providerAcceptedAtUtc: row.provider_accepted_at_utc || null,
      error: row.delivery_error || null,
      acknowledgedAtUtc: row.acknowledged_at_utc,
      acknowledgmentCount: row.acknowledgment_count
    },
    recipientTokenExpiresAtUtc: row.recipient_token_expires_at_utc,
    purgedAtUtc: row.purged_at_utc
  };
}

function resolveNextStep(code, customText) {
  const safeCode = String(code || 'text_first').trim();
  if (safeCode === 'custom') {
    const trimmed = String(customText || '').trim().slice(0, 220);
    if (!trimmed) {
      throw new StandbyError('INVALID_INSTRUCTION', 'Please enter a short instruction for your contact.');
    }
    return { code: 'custom', text: trimmed };
  }
  const preset = NEXT_STEP_PRESETS.find((p) => p.code === safeCode);
  if (!preset) {
    return { code: 'text_first', text: NEXT_STEP_PRESETS[0].text };
  }
  return { code: preset.code, text: preset.text };
}

export function listContactsForUser(db, userId) {
  const rows = db
    .prepare(
      `SELECT id, display_name, channel, destination, is_verified, is_demo_allowlisted, created_at_utc, verified_at_utc
       FROM standby_contacts
       WHERE owner_user_id = ?
       ORDER BY is_verified DESC, is_demo_allowlisted DESC, created_at_utc DESC`
    )
    .all(userId);

  return rows.map((r) => ({
    id: r.id,
    displayName: r.display_name,
    channel: r.channel,
    destinationMasked: maskDestination(r.destination),
    isVerified: Boolean(r.is_verified),
    isDemoAllowlisted: Boolean(r.is_demo_allowlisted),
    verifiedAtUtc: r.verified_at_utc || null
  }));
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 200;
}

function hashVerificationCode(code) {
  return crypto.createHash('sha256').update(String(code).trim()).digest('hex');
}

function generateVerificationCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export async function createStandbyContact(
  db,
  config,
  userId,
  input,
  { nowDate = new Date(), fetchImpl = fetch } = {}
) {
  const displayName = String(input?.displayName || '').trim().slice(0, 80);
  const requestedChannel = String(input?.channel || 'whatsapp').trim().toLowerCase();
  const channel = ['sms', 'whatsapp', 'email'].includes(requestedChannel)
    ? requestedChannel
    : 'whatsapp';

  if (displayName.length < 2) {
    throw new StandbyError('INVALID_NAME', 'Enter a name for your trusted contact (at least 2 characters).');
  }

  let destination = '';
  if (channel === 'sms' || channel === 'whatsapp') {
    const normalized = normalizePhoneE164(input?.phone || input?.destination || '');
    if (!normalized) {
      throw new StandbyError(
        'INVALID_PHONE',
        'Enter a valid phone number (e.g. 9876543210 or +919876543210).'
      );
    }
    destination = normalized;
  } else {
    const email = String(input?.email || input?.destination || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      throw new StandbyError('INVALID_EMAIL', 'Enter a valid email address for your trusted contact.');
    }
    destination = email;
  }

  const countRow = db
    .prepare('SELECT COUNT(*) AS count FROM standby_contacts WHERE owner_user_id = ?')
    .get(userId);
  if ((countRow?.count || 0) >= 10) {
    throw new StandbyError('CONTACT_LIMIT', 'You can save up to 10 trusted contacts.');
  }

  const duplicate = db
    .prepare(
      'SELECT id FROM standby_contacts WHERE owner_user_id = ? AND lower(destination) = ? AND channel = ? LIMIT 1'
    )
    .get(userId, destination.toLowerCase(), channel);
  if (duplicate) {
    throw new StandbyError('DUPLICATE_CONTACT', 'This contact and channel are already saved.', 409);
  }

  const isChannelLive = Boolean(config.deliveryMode === 'live' && config.availableChannels?.[channel]);

  if (
    isChannelLive &&
    config.allowedRecipients.length > 0 &&
    !config.allowedRecipients.includes(destination.toLowerCase())
  ) {
    throw new StandbyError(
      'RECIPIENT_NOT_ALLOWED',
      'This server restricts delivery to allow-listed recipients.',
      403
    );
  }

  const nowUtc = nowDate.toISOString();
  const id = `ct-${crypto.randomBytes(8).toString('hex')}`;

  if (isChannelLive) {
    const code = generateVerificationCode();
    const expiresUtc = new Date(nowDate.getTime() + 15 * 60 * 1000).toISOString();

    await sendVerificationMessage({
      config,
      channel,
      destination,
      displayName,
      code,
      fetchImpl
    });

    db.prepare(`
      INSERT INTO standby_contacts (
        id, owner_user_id, display_name, channel, destination,
        is_verified, is_demo_allowlisted, verification_code_hash,
        verification_expires_at_utc, created_at_utc
      ) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?)
    `).run(id, userId, displayName, channel, destination, hashVerificationCode(code), expiresUtc, nowUtc);

    const chLabel = channel === 'whatsapp' ? 'WhatsApp' : channel === 'sms' ? 'SMS' : 'email';
    return {
      contact: listContactsForUser(db, userId).find((c) => c.id === id),
      verificationRequired: true,
      message: `We sent a 6-digit consent code via ${chLabel}. Enter it to verify before arming Standby.`
    };
  }

  // Simulated demo mode: keep chosen phone/channel label transparently while routing to Simulated Inbox
  db.prepare(`
    INSERT INTO standby_contacts (
      id, owner_user_id, display_name, channel, destination,
      is_verified, is_demo_allowlisted, verified_at_utc, created_at_utc
    ) VALUES (?, ?, ?, 'simulated_inbox', ?, 1, 1, ?, ?)
  `).run(id, userId, displayName, destination, nowUtc, nowUtc);

  const missingVars =
    channel === 'whatsapp'
      ? 'TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_WHATSAPP_FROM'
      : channel === 'sms'
      ? 'TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_SMS_FROM'
      : 'RESEND_API_KEY and RESEND_FROM_EMAIL';

  return {
    contact: listContactsForUser(db, userId).find((c) => c.id === id),
    verificationRequired: false,
    message: `Saved for demo Simulated Inbox. To send real ${channel.toUpperCase()} messages, add ${missingVars} on the server.`
  };
}

export function verifyStandbyContact(db, userId, contactId, code, nowDate = new Date()) {
  const row = db
    .prepare('SELECT * FROM standby_contacts WHERE id = ? AND owner_user_id = ?')
    .get(contactId, userId);
  if (!row) {
    throw new StandbyError('NOT_FOUND', 'Trusted contact not found.', 404);
  }
  if (row.is_verified) {
    return listContactsForUser(db, userId).find((c) => c.id === contactId);
  }

  const trimmed = String(code || '').trim();
  if (!/^\d{6}$/.test(trimmed)) {
    throw new StandbyError('INVALID_CODE', 'Enter the 6-digit verification code.');
  }

  const expiresMs = Date.parse(row.verification_expires_at_utc || '');
  if (!Number.isFinite(expiresMs) || expiresMs <= nowDate.getTime()) {
    throw new StandbyError('CODE_EXPIRED', 'That code expired. Tap "Resend code" to send a new one.', 410);
  }

  const expected = Buffer.from(row.verification_code_hash || '', 'utf8');
  const actual = Buffer.from(hashVerificationCode(trimmed), 'utf8');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    throw new StandbyError('WRONG_CODE', 'That verification code does not match.', 400);
  }

  const nowUtc = nowDate.toISOString();
  db.prepare(`
    UPDATE standby_contacts
    SET is_verified = 1,
        verified_at_utc = ?,
        verification_code_hash = NULL,
        verification_expires_at_utc = NULL
    WHERE id = ? AND owner_user_id = ?
  `).run(nowUtc, contactId, userId);

  return listContactsForUser(db, userId).find((c) => c.id === contactId);
}

export async function resendContactVerificationCode(
  db,
  config,
  userId,
  contactId,
  { nowDate = new Date(), fetchImpl = fetch } = {}
) {
  const row = db
    .prepare('SELECT * FROM standby_contacts WHERE id = ? AND owner_user_id = ?')
    .get(contactId, userId);
  if (!row) {
    throw new StandbyError('NOT_FOUND', 'Trusted contact not found.', 404);
  }
  if (row.is_verified) {
    throw new StandbyError('ALREADY_VERIFIED', 'This contact is already verified.', 409);
  }
  if (config.deliveryMode !== 'live' || !config.availableChannels?.[row.channel]) {
    throw new StandbyError('CHANNEL_NOT_CONFIGURED', 'This live messaging channel is not configured on the server.', 400);
  }

  const code = generateVerificationCode();
  const expiresUtc = new Date(nowDate.getTime() + 15 * 60 * 1000).toISOString();

  await sendVerificationMessage({
    config,
    channel: row.channel,
    destination: row.destination,
    displayName: row.display_name,
    code,
    fetchImpl
  });

  db.prepare(`
    UPDATE standby_contacts
    SET verification_code_hash = ?, verification_expires_at_utc = ?
    WHERE id = ? AND owner_user_id = ?
  `).run(hashVerificationCode(code), expiresUtc, contactId, userId);

  return { ok: true, message: 'A new 6-digit verification code was sent.' };
}

export function deleteStandbyContact(db, userId, contactId) {
  const row = db
    .prepare('SELECT id FROM standby_contacts WHERE id = ? AND owner_user_id = ?')
    .get(contactId, userId);
  if (!row) {
    throw new StandbyError('NOT_FOUND', 'Trusted contact not found.', 404);
  }

  const activeUsing = db
    .prepare("SELECT id FROM standby_sessions WHERE owner_user_id = ? AND contact_id = ? AND state = 'ACTIVE' LIMIT 1")
    .get(userId, contactId);
  if (activeUsing) {
    throw new StandbyError(
      'CONTACT_IN_USE',
      'End or check in from the active Standby session before removing this contact.',
      409
    );
  }

  // Keep session records intact even if the contact is later removed from the saved list
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.prepare('DELETE FROM standby_contacts WHERE id = ? AND owner_user_id = ?').run(contactId, userId);
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
  return { deleted: true, id: contactId };
}

export function getStandbyBootstrap(db, config, userId, nowDate = new Date()) {
  const activeRow = db
    .prepare(
      `SELECT * FROM standby_sessions
       WHERE owner_user_id = ? AND state = 'ACTIVE'
       ORDER BY created_at_utc DESC
       LIMIT 1`
    )
    .get(userId);

  const historyRows = db
    .prepare(
      `SELECT * FROM standby_sessions
       WHERE owner_user_id = ? AND state != 'ACTIVE'
       ORDER BY created_at_utc DESC
       LIMIT 10`
    )
    .all(userId);

  const latestRow = activeRow || historyRows[0] || null;

  return {
    serverTimeUtc: nowDate.toISOString(),
    demoMode: config.demoMode,
    deliveryMode: config.deliveryMode,
    deliveryReason: config.deliveryReason,
    availableChannels: config.availableChannels,
    schedulerConfigured: true,
    workerIntervalMs: config.workerIntervalMs,
    minDeadlineSeconds: config.minDeadlineSeconds,
    maxDeadlineHours: config.maxDeadlineHours,
    tokenTtlHours: config.tokenTtlHours,
    retentionDays: config.retentionDays,
    presets: NEXT_STEP_PRESETS,
    contacts: listContactsForUser(db, userId),
    session: formatSessionRow(latestRow, config),
    history: historyRows.map((r) => formatSessionRow(r, config))
  };
}

export function getSessionByIdForUser(db, config, userId, sessionId) {
  const row = db
    .prepare('SELECT * FROM standby_sessions WHERE id = ? AND owner_user_id = ?')
    .get(sessionId, userId);
  if (!row) {
    throw new StandbyError('NOT_FOUND', 'Standby session not found.', 404);
  }
  return formatSessionRow(row, config);
}

/**
 * Atomically arms a new Standby session.
 * Enforces:
 *  - One active session per user (SQLite unique partial index)
 *  - Pre-approved / verified contact requirement
 *  - Server-side UTC deadline bounds
 *  - Defaults: allowCallback = false, shareLocation = false
 *  - Only stores location snapshot if user explicitly opted in
 */
export function createStandbySession(db, config, userId, input, nowDate = new Date()) {
  const nowMs = nowDate.getTime();
  const nowUtc = nowDate.toISOString();

  const contactId = String(input?.contactId || '').trim();
  if (!contactId) {
    throw new StandbyError('MISSING_CONTACT', 'Please choose a trusted contact.');
  }

  const contact = db
    .prepare('SELECT * FROM standby_contacts WHERE id = ? AND owner_user_id = ?')
    .get(contactId, userId);

  if (!contact) {
    throw new StandbyError('INVALID_CONTACT', 'Selected trusted contact was not found.', 404);
  }
  if (!contact.is_verified && !contact.is_demo_allowlisted) {
    throw new StandbyError(
      'CONTACT_NOT_VERIFIED',
      'This contact must be verified or allow-listed before Standby can notify them.',
      403
    );
  }

  // Parse deadline from server clock + durationSeconds OR explicit UTC ISO timestamp
  let deadlineMs;
  if (typeof input?.durationSeconds === 'number' && Number.isFinite(input.durationSeconds)) {
    deadlineMs = nowMs + Math.round(input.durationSeconds) * 1000;
  } else if (input?.deadlineUtc) {
    deadlineMs = Date.parse(String(input.deadlineUtc));
  } else {
    throw new StandbyError('MISSING_DEADLINE', 'Please choose a check-in deadline.');
  }

  if (!Number.isFinite(deadlineMs)) {
    throw new StandbyError('INVALID_DEADLINE', 'Invalid deadline format.');
  }

  const minMs = nowMs + config.minDeadlineSeconds * 1000 - 1000; // 1s grace for network jitter
  const maxMs = nowMs + config.maxDeadlineHours * 3600 * 1000;
  if (deadlineMs < minMs) {
    throw new StandbyError(
      'DEADLINE_TOO_SOON',
      `Choose a check-in deadline at least ${config.minDeadlineSeconds} seconds from now.`
    );
  }
  if (deadlineMs > maxMs) {
    throw new StandbyError(
      'DEADLINE_TOO_FAR',
      `Choose a check-in deadline within ${config.maxDeadlineHours} hours.`
    );
  }

  const deadlineUtc = new Date(deadlineMs).toISOString();
  const allowCallback = input?.allowCallback === true; // explicit default: false ("Do not call this phone")
  const shareLocation = input?.shareLocation === true; // explicit default: false (no location shared)
  const nextStep = resolveNextStep(input?.nextStepCode, input?.nextStepText);

  let locationLat = null;
  let locationLon = null;
  let locationAccuracyM = null;
  let locationLabel = null;
  let locationCapturedAtUtc = null;

  if (shareLocation) {
    const snap = input?.locationSnapshot;
    const lat = Number(snap?.lat);
    const lon = Number(snap?.lon);
    if (!snap || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      throw new StandbyError(
        'INVALID_LOCATION_SNAPSHOT',
        'Location sharing is on, but no valid one-time snapshot was captured.'
      );
    }
    locationLat = Number(lat.toFixed(6));
    locationLon = Number(lon.toFixed(6));
    locationAccuracyM = Number.isFinite(Number(snap.accuracyMeters))
      ? Math.max(1, Math.round(Number(snap.accuracyMeters)))
      : null;
    locationLabel = snap.label ? String(snap.label).trim().slice(0, 120) : 'One-time location snapshot';
    locationCapturedAtUtc = snap.capturedAtUtc && Number.isFinite(Date.parse(snap.capturedAtUtc))
      ? new Date(snap.capturedAtUtc).toISOString()
      : nowUtc;
  }

  const sessionId = `stby-${crypto.randomBytes(8).toString('hex')}`;
  const isContactChannelLive =
    config.deliveryMode === 'live' &&
    ['sms', 'whatsapp', 'email'].includes(contact.channel) &&
    Boolean(config.availableChannels?.[contact.channel]);
  const effectiveChannel = isContactChannelLive ? contact.channel : 'simulated_inbox';
  const effectiveMode = isContactChannelLive ? 'live' : 'simulated';

  db.exec('BEGIN IMMEDIATE;');
  try {
    const existingActive = db
      .prepare("SELECT id FROM standby_sessions WHERE owner_user_id = ? AND state = 'ACTIVE' LIMIT 1")
      .get(userId);
    if (existingActive) {
      throw new StandbyError(
        'ACTIVE_SESSION_EXISTS',
        'You already have an active Standby session. Check in or end it first.',
        409
      );
    }

    db.prepare(`
      INSERT INTO standby_sessions (
        id, owner_user_id, contact_id, contact_display_name, contact_channel, contact_destination,
        state, deadline_utc, created_at_utc, updated_at_utc,
        allow_callback, next_step_code, next_step_text,
        share_location, location_lat, location_lon, location_accuracy_m, location_label, location_captured_at_utc,
        delivery_state, delivery_channel, delivery_mode
      ) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NOT_QUEUED', ?, ?)
    `).run(
      sessionId,
      userId,
      contact.id,
      contact.display_name,
      effectiveChannel,
      contact.destination,
      deadlineUtc,
      nowUtc,
      nowUtc,
      allowCallback ? 1 : 0,
      nextStep.code,
      nextStep.text,
      shareLocation ? 1 : 0,
      locationLat,
      locationLon,
      locationAccuracyM,
      locationLabel,
      locationCapturedAtUtc,
      effectiveChannel,
      effectiveMode
    );

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return getSessionByIdForUser(db, config, userId, sessionId);
}

/**
 * Atomically resolves a user check-in or cancellation BEFORE the deadline.
 * If the session has already expired (deadline_utc <= nowUtc) or was marked MISSED,
 * this will NOT falsely report a successful check-in or recall a sent alert.
 */
function resolveSessionByUser(db, config, userId, sessionId, targetState, nowDate = new Date()) {
  const nowUtc = nowDate.toISOString();

  db.exec('BEGIN IMMEDIATE;');
  try {
    const row = db
      .prepare('SELECT * FROM standby_sessions WHERE id = ? AND owner_user_id = ?')
      .get(sessionId, userId);

    if (!row) {
      throw new StandbyError('NOT_FOUND', 'Standby session not found.', 404);
    }

    if (row.state === targetState) {
      // Idempotent repeat of same confirmed action
      db.exec('COMMIT;');
      return { session: formatSessionRow(row, config), alreadyResolved: true };
    }

    if (row.state === 'MISSED') {
      throw new StandbyError(
        'ALREADY_MISSED',
        'The deadline already passed and the alert path has started. A sent alert cannot be recalled.',
        409
      );
    }

    if (row.state !== 'ACTIVE') {
      throw new StandbyError(
        'INVALID_STATE',
        `This Standby session is already ${row.state.toLowerCase().replace('_', ' ')}.`,
        409
      );
    }

    const result = db
      .prepare(`
        UPDATE standby_sessions
        SET state = ?, resolved_at_utc = ?, updated_at_utc = ?
        WHERE id = ? AND owner_user_id = ? AND state = 'ACTIVE' AND deadline_utc > ?
      `)
      .run(targetState, nowUtc, nowUtc, sessionId, userId, nowUtc);

    if (result.changes === 0) {
      throw new StandbyError(
        'DEADLINE_PASSED',
        'The check-in deadline has already passed on the server. The alert may still go out.',
        409
      );
    }

    const updated = db
      .prepare('SELECT * FROM standby_sessions WHERE id = ?')
      .get(sessionId);

    db.exec('COMMIT;');
    return { session: formatSessionRow(updated, config), alreadyResolved: false };
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function checkInStandbySession(db, config, userId, sessionId, nowDate = new Date()) {
  return resolveSessionByUser(db, config, userId, sessionId, 'CHECKED_IN', nowDate);
}

export function endStandbySession(db, config, userId, sessionId, nowDate = new Date()) {
  return resolveSessionByUser(db, config, userId, sessionId, 'ENDED', nowDate);
}

/**
 * Atomically transitions overdue ACTIVE sessions to MISSED and enqueues one persistent outbox row.
 * Safe under duplicate/concurrent worker runs and server restarts.
 */
export function enqueueOverdueSessions(db, config, nowDate = new Date()) {
  const nowUtc = nowDate.toISOString();
  const tokenExpiresUtc = new Date(
    nowDate.getTime() + config.tokenTtlHours * 3600 * 1000
  ).toISOString();

  const dueIds = db
    .prepare(
      `SELECT id FROM standby_sessions
       WHERE state = 'ACTIVE' AND deadline_utc <= ?
       ORDER BY deadline_utc ASC`
    )
    .all(nowUtc);

  const enqueued = [];
  for (const { id } of dueIds) {
    const token = generateOpaqueToken();
    const tokenHash = hashRecipientToken(token);
    const outboxId = `out-${crypto.randomBytes(8).toString('hex')}`;
    const idempotencyKey = `standby-missed:${id}`;
    const recipientPath = `/standby/r/${token}`;

    db.exec('BEGIN IMMEDIATE;');
    try {
      const update = db
        .prepare(`
          UPDATE standby_sessions
          SET state = 'MISSED',
              resolved_at_utc = ?,
              updated_at_utc = ?,
              recipient_token_hash = ?,
              recipient_token_expires_at_utc = ?,
              delivery_state = 'QUEUED'
          WHERE id = ? AND state = 'ACTIVE' AND deadline_utc <= ?
        `)
        .run(nowUtc, nowUtc, tokenHash, tokenExpiresUtc, id, nowUtc);

      if (update.changes === 0) {
        db.exec('ROLLBACK;');
        continue;
      }

      const session = db.prepare('SELECT * FROM standby_sessions WHERE id = ?').get(id);
      const isLiveChannel =
        config.deliveryMode === 'live' &&
        ['sms', 'whatsapp', 'email'].includes(session.contact_channel) &&
        Boolean(config.availableChannels?.[session.contact_channel]);
      const channel = isLiveChannel ? session.contact_channel : 'simulated_inbox';
      const deliveryMode = isLiveChannel ? 'live' : 'simulated';

      const payloadJson = JSON.stringify({
        sessionId: session.id,
        recipientName: session.contact_display_name,
        destination: session.contact_destination,
        preferredChannel: session.contact_channel,
        recipientPath
      });

      const outboxInsert = db
        .prepare(`
          INSERT OR IGNORE INTO standby_outbox (
            id, session_id, idempotency_key, channel, delivery_mode, status,
            attempt_count, max_attempts, next_attempt_at_utc, payload_json,
            created_at_utc, updated_at_utc
          ) VALUES (?, ?, ?, ?, ?, 'QUEUED', 0, ?, ?, ?, ?, ?)
        `)
        .run(
          outboxId,
          session.id,
          idempotencyKey,
          channel,
          deliveryMode,
          config.maxOutboxAttempts,
          nowUtc,
          payloadJson,
          nowUtc,
          nowUtc
        );

      if (outboxInsert.changes > 0) {
        enqueued.push({ sessionId: session.id, outboxId, idempotencyKey });
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  return enqueued;
}

/**
 * Claims and processes pending outbox items with retry backoff and crash-safe lease expiry.
 */
export async function processOutboxBatch(
  db,
  config,
  { nowDate = new Date(), limit = 10, deliverFn = deliverOutboxItem, fetchImpl = fetch } = {}
) {
  const nowUtc = nowDate.toISOString();
  const leaseUntilUtc = new Date(nowDate.getTime() + 30_000).toISOString();

  // Recover any stale SENDING leases left behind by a crashed worker
  db.prepare(`
    UPDATE standby_outbox
    SET status = 'QUEUED', locked_until_utc = NULL, updated_at_utc = ?
    WHERE status = 'SENDING' AND locked_until_utc IS NOT NULL AND locked_until_utc <= ?
  `).run(nowUtc, nowUtc);

  const candidates = db
    .prepare(`
      SELECT id FROM standby_outbox
      WHERE status = 'QUEUED' AND next_attempt_at_utc <= ?
      ORDER BY next_attempt_at_utc ASC
      LIMIT ?
    `)
    .all(nowUtc, limit);

  const results = [];
  for (const { id } of candidates) {
    let claimedRow = null;
    db.exec('BEGIN IMMEDIATE;');
    try {
      const res = db
        .prepare(`
          UPDATE standby_outbox
          SET status = 'SENDING',
              locked_until_utc = ?,
              attempt_count = attempt_count + 1,
              updated_at_utc = ?
          WHERE id = ? AND status = 'QUEUED' AND next_attempt_at_utc <= ?
        `)
        .run(leaseUntilUtc, nowUtc, id, nowUtc);

      if (res.changes === 0) {
        db.exec('ROLLBACK;');
        continue;
      }
      claimedRow = db.prepare('SELECT * FROM standby_outbox WHERE id = ?').get(id);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    const payload = JSON.parse(claimedRow.payload_json);
    try {
      const outcome = await deliverFn({
        db,
        config,
        outboxRow: claimedRow,
        payload,
        nowUtc,
        fetchImpl
      });

      db.exec('BEGIN IMMEDIATE;');
      try {
        db.prepare(`
          UPDATE standby_outbox
          SET status = ?,
              provider_message_id = ?,
              locked_until_utc = NULL,
              last_error = NULL,
              sent_at_utc = ?,
              updated_at_utc = ?
          WHERE id = ?
        `).run(outcome.status, outcome.providerMessageId, nowUtc, nowUtc, claimedRow.id);

        // Do not overwrite ACKNOWLEDGED_BY_CONTACT if an ack raced ahead
        db.prepare(`
          UPDATE standby_sessions
          SET delivery_state = ?,
              delivery_channel = ?,
              delivery_mode = ?,
              delivery_error = NULL,
              provider_accepted_at_utc = COALESCE(provider_accepted_at_utc, ?),
              updated_at_utc = ?
          WHERE id = ? AND delivery_state != 'ACKNOWLEDGED_BY_CONTACT'
        `).run(
          outcome.deliveryState,
          claimedRow.channel,
          claimedRow.delivery_mode,
          nowUtc,
          nowUtc,
          claimedRow.session_id
        );
        db.exec('COMMIT;');
      } catch (dbErr) {
        db.exec('ROLLBACK;');
        throw dbErr;
      }

      results.push({ outboxId: claimedRow.id, sessionId: claimedRow.session_id, status: outcome.status });
    } catch (sendErr) {
      const isPermanent = Boolean(sendErr.nonRetryable) || claimedRow.attempt_count >= claimedRow.max_attempts;
      const backoffSeconds = Math.min(300, Math.pow(2, claimedRow.attempt_count) * 5);
      const nextAttemptUtc = new Date(nowDate.getTime() + backoffSeconds * 1000).toISOString();
      const safeError = String(sendErr.message || 'Delivery error').slice(0, 220);

      db.exec('BEGIN IMMEDIATE;');
      try {
        db.prepare(`
          UPDATE standby_outbox
          SET status = ?,
              locked_until_utc = NULL,
              last_error = ?,
              next_attempt_at_utc = ?,
              updated_at_utc = ?
          WHERE id = ?
        `).run(isPermanent ? 'FAILED' : 'QUEUED', safeError, nextAttemptUtc, nowUtc, claimedRow.id);

        if (isPermanent) {
          db.prepare(`
            UPDATE standby_sessions
            SET delivery_state = 'DELIVERY_FAILED',
                delivery_error = ?,
                updated_at_utc = ?
            WHERE id = ? AND delivery_state != 'ACKNOWLEDGED_BY_CONTACT'
          `).run(safeError, nowUtc, claimedRow.session_id);
        }
        db.exec('COMMIT;');
      } catch (dbErr) {
        db.exec('ROLLBACK;');
        throw dbErr;
      }

      results.push({
        outboxId: claimedRow.id,
        sessionId: claimedRow.session_id,
        status: isPermanent ? 'FAILED' : 'RETRY_SCHEDULED'
      });
    }
  }

  return results;
}

/**
 * Purges expired recipient tokens, optional location snapshots, and old simulated inbox records.
 */
export function runRetentionCleanup(db, config, nowDate = new Date()) {
  const cutoffUtc = new Date(
    nowDate.getTime() - config.retentionDays * 24 * 3600 * 1000
  ).toISOString();
  const nowUtc = nowDate.toISOString();

  const purgedSessions = db
    .prepare(`
      UPDATE standby_sessions
      SET location_lat = NULL,
          location_lon = NULL,
          location_accuracy_m = NULL,
          location_label = NULL,
          recipient_token_hash = NULL,
          purged_at_utc = ?
      WHERE state != 'ACTIVE'
        AND purged_at_utc IS NULL
        AND COALESCE(resolved_at_utc, updated_at_utc) <= ?
    `)
    .run(nowUtc, cutoffUtc).changes;

  const purgedInbox = db
    .prepare('DELETE FROM standby_simulated_inbox WHERE received_at_utc <= ?')
    .run(cutoffUtc).changes;

  return { purgedSessions, purgedInbox };
}

/**
 * Full durable worker tick: enqueue overdue sessions, process outbox, and run retention cleanup.
 */
export async function runStandbyWorkerTick(db, config, options = {}) {
  const nowDate = options.nowDate || new Date();
  const enqueued = enqueueOverdueSessions(db, config, nowDate);
  const processed = await processOutboxBatch(db, config, {
    nowDate,
    limit: options.limit || 10,
    deliverFn: options.deliverFn || deliverOutboxItem,
    fetchImpl: options.fetchImpl || fetch
  });
  const retention = runRetentionCleanup(db, config, nowDate);
  return { serverTimeUtc: nowDate.toISOString(), enqueued, processed, retention };
}

/**
 * Read-only recipient view (GET). MUST NEVER acknowledge receipt or mutate state.
 */
export function getRecipientView(db, config, rawToken, nowDate = new Date()) {
  const token = String(rawToken || '').trim();
  if (!token || token.length < 16) {
    throw new StandbyError('INVALID_LINK', 'This Standby link is invalid.', 404);
  }

  const tokenHash = hashRecipientToken(token);
  const row = db
    .prepare('SELECT * FROM standby_sessions WHERE recipient_token_hash = ? LIMIT 1')
    .get(tokenHash);

  if (!row) {
    throw new StandbyError('INVALID_LINK', 'This Standby link is invalid or has expired.', 404);
  }

  if (row.purged_at_utc) {
    throw new StandbyError('LINK_EXPIRED', 'This Standby link has expired and its details were removed.', 410);
  }

  const expiresMs = Date.parse(row.recipient_token_expires_at_utc || '');
  if (!Number.isFinite(expiresMs) || expiresMs <= nowDate.getTime()) {
    throw new StandbyError('LINK_EXPIRED', 'This Standby link has expired.', 410);
  }

  return {
    sessionId: row.id,
    headline: 'Check-in missed. Safety unknown.',
    missedAtUtc: row.deadline_utc,
    allowCallback: Boolean(row.allow_callback),
    callbackInstruction: row.allow_callback
      ? 'You may try calling this phone once.'
      : 'Do not call this phone',
    nextStepText: row.next_step_text,
    shareLocation: Boolean(row.share_location),
    locationSnapshot:
      row.share_location && row.location_lat != null && row.location_lon != null
        ? {
            lat: row.location_lat,
            lon: row.location_lon,
            accuracyMeters: row.location_accuracy_m,
            label: row.location_label,
            capturedAtUtc: row.location_captured_at_utc
          }
        : null,
    deliveryMode: row.delivery_mode || config.deliveryMode,
    acknowledged: Boolean(row.acknowledged_at_utc),
    acknowledgedAtUtc: row.acknowledged_at_utc,
    tokenExpiresAtUtc: row.recipient_token_expires_at_utc
  };
}

/**
 * Explicit acknowledgment action (POST). Idempotent on repeat clicks.
 */
export function acknowledgeRecipientLink(db, config, rawToken, nowDate = new Date()) {
  const token = String(rawToken || '').trim();
  if (!token || token.length < 16) {
    throw new StandbyError('INVALID_LINK', 'This Standby link is invalid.', 404);
  }

  const tokenHash = hashRecipientToken(token);
  const nowUtc = nowDate.toISOString();

  db.exec('BEGIN IMMEDIATE;');
  try {
    const row = db
      .prepare('SELECT * FROM standby_sessions WHERE recipient_token_hash = ? LIMIT 1')
      .get(tokenHash);

    if (!row) {
      throw new StandbyError('INVALID_LINK', 'This Standby link is invalid or has expired.', 404);
    }
    if (row.purged_at_utc) {
      throw new StandbyError('LINK_EXPIRED', 'This Standby link has expired.', 410);
    }
    const expiresMs = Date.parse(row.recipient_token_expires_at_utc || '');
    if (!Number.isFinite(expiresMs) || expiresMs <= nowDate.getTime()) {
      throw new StandbyError('LINK_EXPIRED', 'This Standby link has expired.', 410);
    }

    const alreadyAcknowledged = Boolean(row.acknowledged_at_utc);
    if (!alreadyAcknowledged) {
      db.prepare(`
        UPDATE standby_sessions
        SET delivery_state = 'ACKNOWLEDGED_BY_CONTACT',
            acknowledged_at_utc = ?,
            acknowledgment_count = acknowledgment_count + 1,
            updated_at_utc = ?
        WHERE id = ? AND acknowledged_at_utc IS NULL
      `).run(nowUtc, nowUtc, row.id);
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  const view = getRecipientView(db, config, token, nowDate);
  return {
    ...view,
    confirmationMessage: "Receipt acknowledged. This doesn't mean help has arrived."
  };
}

export function listSimulatedInbox(db, limit = 20) {
  return db
    .prepare(
      `SELECT id, session_id, recipient_name, recipient_destination_masked,
              preview_subject, preview_body, recipient_path, received_at_utc
       FROM standby_simulated_inbox
       ORDER BY received_at_utc DESC
       LIMIT ?`
    )
    .all(limit)
    .map((r) => ({
      id: r.id,
      sessionId: r.session_id,
      recipientName: r.recipient_name,
      recipientDestinationMasked: r.recipient_destination_masked,
      previewSubject: r.preview_subject,
      previewBody: r.preview_body,
      recipientPath: r.recipient_path,
      receivedAtUtc: r.received_at_utc,
      simulated: true
    }));
}
