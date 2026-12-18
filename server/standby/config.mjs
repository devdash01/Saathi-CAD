import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Loads configuration from environment variables with safe demo defaults.
 * Never logs secrets, tokens, phone numbers, emails, or coordinates.
 */
export function loadStandbyConfig(env = process.env) {
  const port = Number(env.STANDBY_PORT || env.PORT || 8787);
  const host = env.STANDBY_HOST || '127.0.0.1';
  const dbPath = env.STANDBY_DB_PATH
    ? path.resolve(env.STANDBY_DB_PATH)
    : path.join(__dirname, 'data', 'standby.sqlite');

  const demoMode = env.STANDBY_DEMO_MODE !== 'false';
  const publicBaseUrl = (env.STANDBY_PUBLIC_BASE_URL || 'http://127.0.0.1:5173').replace(/\/+$/, '');
  const workerIntervalMs = Math.max(500, Number(env.STANDBY_WORKER_INTERVAL_MS || 2000));
  const tokenTtlHours = Math.max(1, Number(env.STANDBY_RECIPIENT_TOKEN_TTL_HOURS || 24));
  const retentionDays = Math.max(1, Number(env.STANDBY_RETENTION_DAYS || 7));
  const minDeadlineSeconds = demoMode
    ? Math.max(5, Number(env.STANDBY_MIN_DEADLINE_SECONDS || 10))
    : Math.max(60, Number(env.STANDBY_MIN_DEADLINE_SECONDS || 60));
  const maxDeadlineHours = Math.max(1, Number(env.STANDBY_MAX_DEADLINE_HOURS || 24));
  const maxOutboxAttempts = Math.max(1, Number(env.STANDBY_MAX_OUTBOX_ATTEMPTS || 5));

  // Optional real SMS / WhatsApp delivery via Twilio REST API
  const twilioAccountSid = (env.TWILIO_ACCOUNT_SID || '').trim();
  const twilioAuthToken = (env.TWILIO_AUTH_TOKEN || '').trim();
  const twilioSmsFrom = (env.TWILIO_SMS_FROM || '').trim();
  const twilioWhatsappFrom = (env.TWILIO_WHATSAPP_FROM || '').trim();
  const twilioWhatsappContentSid = (env.TWILIO_WHATSAPP_CONTENT_SID || '').trim();
  const hasTwilioAuth = Boolean(twilioAccountSid && twilioAuthToken);
  const hasLiveSms = Boolean(hasTwilioAuth && twilioSmsFrom);
  const hasLiveWhatsapp = Boolean(hasTwilioAuth && twilioWhatsappFrom);

  // Optional real delivery via Resend HTTP API (supports Idempotency-Key header)
  const resendApiKey = (env.RESEND_API_KEY || '').trim();
  const resendFromEmail = (env.RESEND_FROM_EMAIL || '').trim();
  const hasLiveEmail = Boolean(resendApiKey && resendFromEmail);

  const allowedRecipients = (env.STANDBY_ALLOWED_RECIPIENTS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const requestedDeliveryMode = (env.STANDBY_DELIVERY_MODE || 'auto').toLowerCase();
  const hasAnyLiveChannel = hasLiveSms || hasLiveWhatsapp || hasLiveEmail;

  const enabledNames = [
    hasLiveWhatsapp ? 'WhatsApp' : null,
    hasLiveSms ? 'SMS' : null,
    hasLiveEmail ? 'Email' : null
  ].filter(Boolean);

  let deliveryMode = 'simulated';
  let deliveryReason =
    'No messaging provider credentials configured yet (set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_SMS_FROM / TWILIO_WHATSAPP_FROM for real SMS & WhatsApp). Using demo simulated inbox.';

  if (requestedDeliveryMode === 'simulated') {
    deliveryMode = 'simulated';
    deliveryReason = 'Simulated inbox mode explicitly selected.';
  } else if (hasAnyLiveChannel) {
    deliveryMode = 'live';
    deliveryReason = `Live delivery active via: ${enabledNames.join(', ')}.`;
  } else if (requestedDeliveryMode === 'twilio' || requestedDeliveryMode === 'resend' || requestedDeliveryMode === 'live') {
    deliveryMode = 'simulated';
    deliveryReason =
      'Live mode requested, but Twilio/Resend credentials are missing. Falling back to simulated inbox.';
  }

  const availableChannels = {
    sms: hasLiveSms,
    whatsapp: hasLiveWhatsapp,
    email: hasLiveEmail
  };

  // Optional worker secret for POST /api/standby/internal/tick (cron triggers)
  const workerSecret = (env.STANDBY_WORKER_SECRET || '').trim();

  // Demo auth token (reuses existing Saathi demo identity if no external auth provider is wired)
  const demoUserId = (env.STANDBY_DEMO_USER_ID || 'demo-user-ananya').trim();
  const allowedOrigins = (env.STANDBY_ALLOWED_ORIGINS || 'http://127.0.0.1:5173,http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    port,
    host,
    dbPath,
    demoMode,
    publicBaseUrl,
    workerIntervalMs,
    tokenTtlHours,
    retentionDays,
    minDeadlineSeconds,
    maxDeadlineHours,
    maxOutboxAttempts,
    deliveryMode,
    deliveryReason,
    availableChannels,
    twilioAccountSid,
    twilioAuthToken,
    twilioSmsFrom,
    twilioWhatsappFrom,
    twilioWhatsappContentSid,
    resendApiKey,
    resendFromEmail,
    allowedRecipients,
    workerSecret,
    demoUserId,
    allowedOrigins
  };
}
