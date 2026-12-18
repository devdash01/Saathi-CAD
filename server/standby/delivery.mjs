import crypto from 'node:crypto';

/**
 * Masks an email or phone destination so raw PII is never exposed in logs or inbox lists.
 */
export function maskDestination(destination = '') {
  const s = String(destination).trim();
  if (!s) return '***';
  if (s.includes('@')) {
    const [local, domain] = s.split('@');
    const visible = local.slice(0, 2);
    return `${visible}***@${domain}`;
  }
  if (s.length <= 4) return '****';
  return `${s.slice(0, 2)}***${s.slice(-2)}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Builds the privacy-safe notification preview (plain text + clean HTML).
 * Keeps private details (exact location, custom note, phone numbers) out of previews.
 */
export function buildPrivacySafeNotification({ recipientUrl }) {
  const subject = 'Saathi Standby: Check-in missed';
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

  return { subject, body, html };
}

/**
 * Sends a 6-digit verification code email when live email (Resend) is configured.
 */
export async function sendVerificationEmail({
  config,
  destination,
  displayName,
  code,
  fetchImpl = fetch
}) {
  const destLower = String(destination || '').trim().toLowerCase();
  if (config.allowedRecipients.length > 0 && !config.allowedRecipients.includes(destLower)) {
    const err = new Error('This email address is not permitted by STANDBY_ALLOWED_RECIPIENTS.');
    err.nonRetryable = true;
    throw err;
  }

  const subject = 'Confirm you agree to be a Saathi Standby contact';
  const text = [
    `Hi ${displayName},`,
    'Someone added this email address as a trusted contact in Saathi Standby (an opt-in timed check-in).',
    `If you agree to receive missed check-in alerts, share this verification code with them: ${code}`,
    'If you did not expect this, ignore this email and no alerts will be sent.'
  ].join('\n\n');

  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.resendApiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: config.resendFromEmail,
      to: [destination],
      subject,
      text
    })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Email provider rejected verification (${res.status}): ${errText.slice(0, 180)}`);
  }

  return true;
}

/**
 * Dispatches one outbox item via either:
 *  - 'simulated_inbox': writes durably into standby_simulated_inbox (demo only, clearly labelled)
 *  - 'email' (Resend API): sends real email using Idempotency-Key
 */
export async function deliverOutboxItem({ db, config, outboxRow, payload, nowUtc, fetchImpl = fetch }) {
  const recipientPath = payload.recipientPath;
  const recipientUrl = `${config.publicBaseUrl}${recipientPath}`;
  const preview = buildPrivacySafeNotification({ recipientUrl });

  if (outboxRow.channel === 'email' && outboxRow.delivery_mode === 'live') {
    const destLower = String(payload.destination || '').trim().toLowerCase();
    if (config.allowedRecipients.length > 0 && !config.allowedRecipients.includes(destLower)) {
      const err = new Error('Recipient is not in STANDBY_ALLOWED_RECIPIENTS allow-list.');
      err.nonRetryable = true;
      throw err;
    }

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

  // Simulated Inbox (explicit demo fallback — never reported as a real email/SMS delivery)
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
    preview.subject,
    preview.body,
    recipientPath,
    nowUtc
  );

  return {
    status: 'DELIVERED',
    deliveryState: 'DELIVERY_CONFIRMED',
    providerMessageId: simId
  };
}
