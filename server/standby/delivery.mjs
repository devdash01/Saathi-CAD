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

/**
 * Builds the privacy-safe notification preview.
 * Keeps private details (exact location, custom note, phone numbers) out of previews.
 */
export function buildPrivacySafeNotification({ recipientUrl }) {
  return {
    subject: 'Saathi Standby: Check-in missed',
    body: [
      'A Saathi Standby check-in was missed. Safety is unknown.',
      'Open this link to view the instructions they chose to share and acknowledge receipt:',
      recipientUrl,
      'Note: Do not assume help has arrived. This notification is not an emergency dispatch.'
    ].join('\n\n')
  };
}

/**
 * Dispatches one outbox item via either:
 *  - 'simulated_inbox': writes durably into standby_simulated_inbox (demo only, clearly labelled)
 *  - 'email' (Resend API): sends real test email to an allow-listed address using Idempotency-Key
 *
 * Returns { status: 'ACCEPTED' | 'DELIVERED', providerMessageId } or throws a retryable/fatal Error.
 */
export async function deliverOutboxItem({ db, config, outboxRow, payload, nowUtc, fetchImpl = fetch }) {
  const recipientPath = payload.recipientPath;
  const recipientUrl = `${config.publicBaseUrl}${recipientPath}`;
  const preview = buildPrivacySafeNotification({ recipientUrl });

  // Always enforce explicit allow-list before live email delivery
  if (outboxRow.channel === 'email' && outboxRow.delivery_mode === 'live') {
    const destLower = String(payload.destination || '').trim().toLowerCase();
    if (!config.allowedRecipients.includes(destLower)) {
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
        text: preview.body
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
