import crypto from 'node:crypto';

/**
 * Masks a phone number or email so raw PII is never exposed in logs or inbox lists.
 */
export function maskDestination(destination = '') {
  const s = String(destination).trim();
  if (!s) return '***';
  if (s.includes('@')) {
    const [local, domain] = s.split('@');
    const visible = local.slice(0, 2);
    return `${visible}***@${domain}`;
  }
  const clean = s.replace(/\s+/g, '');
  if (clean.length <= 5) return '****';
  return `${clean.slice(0, 3)}***${clean.slice(-3)}`;
}

/**
 * Normalizes a phone number to E.164 format.
 * 10-digit Indian numbers (e.g. 9876543210) automatically get +91 prefix.
 */
export function normalizePhoneE164(raw = '') {
  const stripped = String(raw).trim().replace(/[\s\-()]/g, '');
  if (!stripped) return '';
  if (/^\+[1-9]\d{7,14}$/.test(stripped)) return stripped;
  const digits = stripped.replace(/\D/g, '');
  if (/^\d{10}$/.test(digits)) return `+91${digits}`;
  if (/^91\d{10}$/.test(digits)) return `+${digits}`;
  if (/^[1-9]\d{7,14}$/.test(digits)) return `+${digits}`;
  return '';
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Builds the privacy-safe notification preview (SMS/WhatsApp text + Email HTML/text).
 * Keeps private details (exact location, custom note, phone numbers) out of previews.
 */
export function buildPrivacySafeNotification({ recipientUrl }) {
  const subject = 'Saathi Standby: Check-in missed';
  const smsBody = [
    'Saathi Standby: Check-in missed. Safety unknown.',
    `View instructions & acknowledge: ${recipientUrl}`,
    'This is not an emergency dispatch.'
  ].join('\n');

  const body = [
    'A Saathi Standby check-in was missed. Safety is unknown.',
    'Open this link to view the instructions they chose to share and acknowledge receipt:',
    recipientUrl,
    'Note: Do not assume help has arrived. This notification is not an emergency dispatch.'
  ].join('\n\n');

  const safeUrl = escapeHtml(recipientUrl);
  const html = `
  <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 20px; background: #f8fafc; color: #0f172a;">
    <div style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 12px; padding: 24px;">
      <p style="margin: 0 0 8px; font-size: 12px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #0f766e;">Saathi Standby</p>
      <h1 style="margin: 0 0 12px; font-size: 20px; font-weight: 800; color: #0f172a;">Check-in missed. Safety unknown.</h1>
      <p style="margin: 0 0 18px; font-size: 14px; line-height: 1.5; color: #334155;">
        Open the private link below to read the instructions shared with you and acknowledge receipt.
      </p>
      <a href="${safeUrl}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 14px; padding: 12px 18px; border-radius: 8px;">
        View instructions &amp; acknowledge
      </a>
      <p style="margin: 18px 0 0; font-size: 12px; line-height: 1.45; color: #64748b;">
        This link is private and expires automatically. Do not assume help has arrived. This is not an emergency dispatch.
      </p>
    </div>
  </div>`.trim();

  return { subject, body, smsBody, html };
}

function checkAllowList(config, destination) {
  if (!config.allowedRecipients || config.allowedRecipients.length === 0) return;
  const destLower = String(destination || '').trim().toLowerCase();
  if (!config.allowedRecipients.includes(destLower)) {
    const err = new Error('This recipient is not permitted by STANDBY_ALLOWED_RECIPIENTS.');
    err.nonRetryable = true;
    throw err;
  }
}

/**
 * Sends a real SMS or WhatsApp message via Twilio REST API.
 * Requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_SMS_FROM / TWILIO_WHATSAPP_FROM.
 */
export async function sendTwilioMessage({
  config,
  channel,
  to,
  body,
  contentVariables,
  fetchImpl = fetch
}) {
  checkAllowList(config, to);

  const isWhatsapp = channel === 'whatsapp';
  const rawFrom = isWhatsapp ? config.twilioWhatsappFrom : config.twilioSmsFrom;
  if (!config.twilioAccountSid || !config.twilioAuthToken || !rawFrom) {
    const err = new Error(
      isWhatsapp
        ? 'Twilio WhatsApp is not configured (missing TWILIO_WHATSAPP_FROM).'
        : 'Twilio SMS is not configured (missing TWILIO_SMS_FROM).'
    );
    err.nonRetryable = true;
    throw err;
  }

  const fromValue = isWhatsapp && !rawFrom.startsWith('whatsapp:') ? `whatsapp:${rawFrom}` : rawFrom;
  const toValue = isWhatsapp && !to.startsWith('whatsapp:') ? `whatsapp:${to}` : to;

  const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
    config.twilioAccountSid
  )}/Messages.json`;

  const authHeader = `Basic ${Buffer.from(
    `${config.twilioAccountSid}:${config.twilioAuthToken}`
  ).toString('base64')}`;

  const form = new URLSearchParams({
    From: fromValue,
    To: toValue
  });

  if (isWhatsapp && config.twilioWhatsappContentSid) {
    form.set('ContentSid', config.twilioWhatsappContentSid);
    if (contentVariables) {
      form.set('ContentVariables', JSON.stringify(contentVariables));
    }
  } else {
    form.set('Body', body);
  }

  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: form.toString()
  });

  if (!res.ok) {
    const errJson = await res.json().catch(() => null);
    const errCode = errJson?.code ? ` [Twilio ${errJson.code}]` : '';
    const errMsg = errJson?.message
      ? String(errJson.message).slice(0, 180)
      : `HTTP ${res.status}`;
    const err = new Error(`Twilio ${channel.toUpperCase()} rejected${errCode}: ${errMsg}`);
    err.status = 502;
    err.code = 'PROVIDER_REJECTED';
    err.nonRetryable = res.status >= 400 && res.status < 500 && res.status !== 429;
    throw err;
  }

  const data = await res.json().catch(() => ({}));
  return {
    providerMessageId: data.sid || `twilio-${channel}-${Date.now()}`
  };
}

/**
 * Sends a 6-digit consent verification code via SMS, WhatsApp, or Email.
 */
export async function sendVerificationMessage({
  config,
  channel,
  destination,
  displayName,
  code,
  fetchImpl = fetch
}) {
  const messageText = `Saathi Standby: ${displayName}, someone added you as a trusted check-in contact. Your consent code is ${code}. Ignore if you did not expect this.`;

  if (channel === 'sms' || channel === 'whatsapp') {
    await sendTwilioMessage({
      config,
      channel,
      to: destination,
      body: messageText,
      contentVariables: { '1': 'Saathi Standby code', '2': String(code) },
      fetchImpl
    });
    return true;
  }

  // Optional Email fallback (Resend)
  checkAllowList(config, destination);
  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.resendApiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: config.resendFromEmail,
      to: [destination],
      subject: 'Confirm you agree to be a Saathi Standby contact',
      text: messageText
    })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Email provider rejected verification (${res.status}): ${errText.slice(0, 180)}`);
  }

  return true;
}

/**
 * Dispatches one outbox item via:
 *  - 'sms' / 'whatsapp' (Twilio REST API)
 *  - 'email' (Resend API with Idempotency-Key)
 *  - 'simulated_inbox' (durable demo fallback — never reported as real SMS/WhatsApp/email)
 */
export async function deliverOutboxItem({ db, config, outboxRow, payload, nowUtc, fetchImpl = fetch }) {
  const recipientPath = payload.recipientPath;
  const recipientUrl = `${config.publicBaseUrl}${recipientPath}`;
  const preview = buildPrivacySafeNotification({ recipientUrl });

  if (outboxRow.delivery_mode === 'live' && (outboxRow.channel === 'sms' || outboxRow.channel === 'whatsapp')) {
    const outcome = await sendTwilioMessage({
      config,
      channel: outboxRow.channel,
      to: payload.destination,
      body: preview.smsBody,
      contentVariables: { '1': 'Missed check-in', '2': recipientUrl },
      fetchImpl
    });
    return {
      status: 'ACCEPTED',
      deliveryState: 'ACCEPTED_BY_PROVIDER',
      providerMessageId: outcome.providerMessageId
    };
  }

  if (outboxRow.delivery_mode === 'live' && outboxRow.channel === 'email') {
    checkAllowList(config, payload.destination);

    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': outboxRow.idempotency_key
      },
      body: JSON.stringify({
        from: config.resendFromEmail,
        to: [payload.destination],
        subject: preview.subject,
        text: preview.body,
        html: preview.html
      })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const err = new Error(`Email provider rejected request (${res.status}): ${errText.slice(0, 180)}`);
      err.nonRetryable = res.status >= 400 && res.status < 500 && res.status !== 429;
      throw err;
    }

    const data = await res.json().catch(() => ({}));
    return {
      status: 'ACCEPTED',
      deliveryState: 'ACCEPTED_BY_PROVIDER',
      providerMessageId: data.id || `resend-${outboxRow.idempotency_key}`
    };
  }

  // Simulated Inbox (explicit demo fallback — never reported as real SMS/WhatsApp/email)
  const simId = `sim-${crypto.randomBytes(8).toString('hex')}`;
  db.prepare(`
    INSERT OR IGNORE INTO standby_simulated_inbox (
      id, outbox_id, session_id, recipient_name, recipient_destination_masked,
      preview_subject, preview_body, recipient_path, received_at_utc
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    simId,
    outboxRow.id,
    outboxRow.session_id,
    payload.recipientName,
    maskDestination(payload.destination),
    payload.preferredChannel === 'sms'
      ? 'Saathi Standby (Simulated SMS)'
      : payload.preferredChannel === 'whatsapp'
      ? 'Saathi Standby (Simulated WhatsApp)'
      : preview.subject,
    preview.smsBody,
    recipientPath,
    nowUtc
  );

  return {
    status: 'DELIVERED',
    deliveryState: 'DELIVERY_CONFIRMED',
    providerMessageId: simId
  };
}
