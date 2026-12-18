import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  AlertCircle,
  MapPin,
  ShieldCheck,
  Inbox,
  UserPlus,
  Trash2,
  CheckCircle2,
  MessageSquare
} from 'lucide-react';
import { deviceLocationService } from '../../services/deviceLocationService';
import {
  standbyApi,
  StandbyApiError,
  formatLocalTime,
  formatLocalDateTime
} from '../../services/standbyApi';
import type {
  CreateStandbyInput,
  StandbyBootstrap,
  StandbyContact,
  StandbyLocationSnapshot,
  StandbySessionState
} from '../../types/standby';
import './standby.css';

interface StandbySetupScreenProps {
  bootstrap: StandbyBootstrap;
  serverOffsetMs: number;
  submitting: boolean;
  setupError: string | null;
  onStart: (input: CreateStandbyInput) => void;
  onContactsChanged: () => Promise<void> | void;
  onBack: () => void;
  onOpenDemoInbox?: () => void;
}

const HISTORY_BADGE_MAP: Record<StandbySessionState, { label: string; cls: string }> = {
  ACTIVE: { label: 'Active', cls: 'stby-badge-active' },
  CHECKED_IN: { label: 'Checked in', cls: 'stby-badge-done' },
  ENDED: { label: 'Ended', cls: 'stby-badge-ended' },
  MISSED: { label: 'Missed', cls: 'stby-badge-missed' }
};

export const StandbySetupScreen: React.FC<StandbySetupScreenProps> = ({
  bootstrap,
  serverOffsetMs,
  submitting,
  setupError,
  onStart,
  onContactsChanged,
  onBack,
  onOpenDemoInbox
}) => {
  const contacts = useMemo(() => bootstrap.contacts ?? [], [bootstrap.contacts]);
  const presets = useMemo(() => bootstrap.presets ?? [], [bootstrap.presets]);
  const history = useMemo(() => bootstrap.history ?? [], [bootstrap.history]);

  const defaultPresetDuration = bootstrap.demoMode ? 60 : 900;
  const [durationMode, setDurationMode] = useState<'preset' | 'custom'>('preset');
  const [selectedDurationSec, setSelectedDurationSec] = useState<number>(defaultPresetDuration);
  const [customDateTime, setCustomDateTime] = useState<string>(() => {
    const d = new Date(Date.now() + serverOffsetMs + 30 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });

  const [contactId, setContactId] = useState<string>(() => {
    const firstVerified = contacts.find((c) => c.isVerified);
    return firstVerified?.id || contacts[0]?.id || '';
  });

  // Inline add-contact & verification state (WhatsApp / SMS preferred)
  const [showAddForm, setShowAddForm] = useState<boolean>(contacts.length === 0);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newChannel, setNewChannel] = useState<'whatsapp' | 'sms'>('whatsapp');
  const [contactBusy, setContactBusy] = useState(false);
  const [contactNotice, setContactNotice] = useState<string | null>(null);
  const [contactError, setContactError] = useState<string | null>(null);
  const [verifyingContactId, setVerifyingContactId] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState('');

  // Safe defaults required by spec:
  // - Default to "Do not call this phone"
  // - Share no location by default
  const [allowCallback, setAllowCallback] = useState<boolean>(false);
  const [shareLocation, setShareLocation] = useState<boolean>(false);
  const [locationSnapshot, setLocationSnapshot] = useState<StandbyLocationSnapshot | null>(null);
  const [locLoading, setLocLoading] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);

  const [nextStepCode, setNextStepCode] = useState<string>(presets[0]?.code || 'text_first');
  const [customInstruction, setCustomInstruction] = useState<string>('');

  const selectedContact: StandbyContact | null =
    contacts.find((c) => c.id === contactId) || contacts.find((c) => c.isVerified) || null;
  const effectiveContactId = selectedContact?.id || '';
  const selectedPreset = presets.find((p) => p.code === nextStepCode);

  const durationOptions = useMemo(() => {
    const list = [
      { label: '1 min', sub: 'Quick test', seconds: 60 },
      { label: '15 min', sub: 'Quick errand', seconds: 900 },
      { label: '30 min', sub: 'Short trip', seconds: 1800 },
      { label: '1 hour', sub: 'Standard', seconds: 3600 }
    ];
    return list.filter((item) => item.seconds >= bootstrap.minDeadlineSeconds);
  }, [bootstrap.minDeadlineSeconds]);

  const previewDeadlineIso = useMemo(() => {
    if (durationMode === 'custom') {
      const parsed = Date.parse(customDateTime);
      return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
    }
    return new Date(Date.now() + serverOffsetMs + selectedDurationSec * 1000).toISOString();
  }, [durationMode, customDateTime, selectedDurationSec, serverOffsetMs]);

  const effectiveInstructionText =
    nextStepCode === 'custom'
      ? customInstruction.trim() || '(Write a short instruction above)'
      : selectedPreset?.text || presets[0]?.text || '';

  const handleAddContact = async () => {
    setContactBusy(true);
    setContactError(null);
    setContactNotice(null);
    try {
      const res = await standbyApi.addContact({
        displayName: newName.trim(),
        phone: newPhone.trim(),
        channel: newChannel
      });
      setNewName('');
      setNewPhone('');
      setContactNotice(res.message);
      setContactId(res.contact.id);
      if (res.verificationRequired) {
        setVerifyingContactId(res.contact.id);
        setVerifyCode('');
      } else {
        setShowAddForm(false);
      }
      await onContactsChanged();
    } catch (err) {
      setContactError(
        err instanceof StandbyApiError ? err.message : 'Could not save trusted contact.'
      );
    } finally {
      setContactBusy(false);
    }
  };

  const handleVerifyContact = async (id: string) => {
    setContactBusy(true);
    setContactError(null);
    setContactNotice(null);
    try {
      await standbyApi.verifyContact(id, verifyCode.trim());
      setVerifyingContactId(null);
      setVerifyCode('');
      setShowAddForm(false);
      setContactId(id);
      setContactNotice('Contact verified. Ready for real email alerts.');
      await onContactsChanged();
    } catch (err) {
      setContactError(
        err instanceof StandbyApiError ? err.message : 'Verification failed.'
      );
    } finally {
      setContactBusy(false);
    }
  };

  const handleResendCode = async (id: string) => {
    setContactBusy(true);
    setContactError(null);
    setContactNotice(null);
    try {
      const res = await standbyApi.resendContactCode(id);
      setContactNotice(res.message);
    } catch (err) {
      setContactError(
        err instanceof StandbyApiError ? err.message : 'Could not resend code.'
      );
    } finally {
      setContactBusy(false);
    }
  };

  const handleDeleteContact = async (id: string) => {
    setContactBusy(true);
    setContactError(null);
    setContactNotice(null);
    try {
      await standbyApi.deleteContact(id);
      if (contactId === id) setContactId('');
      if (verifyingContactId === id) setVerifyingContactId(null);
      await onContactsChanged();
    } catch (err) {
      setContactError(
        err instanceof StandbyApiError ? err.message : 'Could not remove contact.'
      );
    } finally {
      setContactBusy(false);
    }
  };

  const handleToggleLocation = async (checked: boolean) => {
    setShareLocation(checked);
    setLocError(null);
    if (!checked) {
      setLocationSnapshot(null);
      return;
    }
    setLocLoading(true);
    try {
      const res = await deviceLocationService.acquireGpsFix();
      if ((res.source === 'live_gps' || res.source === 'gps_cached') && res.coords) {
        setLocationSnapshot({
          lat: res.coords[0],
          lon: res.coords[1],
          accuracyMeters: res.accuracyMeters || null,
          label: res.address || 'One-time GPS snapshot',
          capturedAtUtc: new Date(Date.now() + serverOffsetMs).toISOString()
        });
      } else {
        setShareLocation(false);
        setLocationSnapshot(null);
        setLocError(
          res.error || 'Could not capture a one-time location snapshot. Location remains off.'
        );
      }
    } catch {
      setShareLocation(false);
      setLocationSnapshot(null);
      setLocError('Location unavailable right now. Location remains off.');
    } finally {
      setLocLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveContactId || !selectedContact?.isVerified) return;

    const input: CreateStandbyInput = {
      contactId: effectiveContactId,
      allowCallback,
      nextStepCode,
      nextStepText: nextStepCode === 'custom' ? customInstruction.trim() : undefined,
      shareLocation: Boolean(shareLocation && locationSnapshot),
      locationSnapshot: shareLocation ? locationSnapshot : null
    };

    if (durationMode === 'custom' && previewDeadlineIso) {
      input.deadlineUtc = previewDeadlineIso;
    } else {
      input.durationSeconds = selectedDurationSec;
    }

    onStart(input);
  };

  const canSubmit =
    Boolean(effectiveContactId) &&
    Boolean(selectedContact?.isVerified) &&
    !submitting &&
    !locLoading &&
    (nextStepCode !== 'custom' || customInstruction.trim().length > 0) &&
    (!shareLocation || Boolean(locationSnapshot)) &&
    Boolean(previewDeadlineIso);

  return (
    <div className="stby-root">
      <header className="stby-header">
        <div className="stby-header-left">
          <button
            type="button"
            className="stby-back-btn"
            onClick={onBack}
            aria-label="Back to Saathi home"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <div className="stby-title">Saathi Standby</div>
            <div className="stby-subtitle">Opt-in timed check-in</div>
          </div>
        </div>
        {bootstrap.deliveryMode === 'live' ? (
          <span className="stby-badge stby-badge-done">
            <MessageSquare size={11} aria-hidden="true" />
            {bootstrap.availableChannels?.whatsapp && bootstrap.availableChannels?.sms
              ? 'WhatsApp & SMS live'
              : bootstrap.availableChannels?.whatsapp
              ? 'WhatsApp live'
              : bootstrap.availableChannels?.sms
              ? 'SMS live'
              : 'Live'}
          </span>
        ) : (
          <span className="stby-badge stby-badge-sim">Simulated inbox</span>
        )}
      </header>

      <form className="stby-scroll" onSubmit={handleSubmit}>
        <div
          className={`stby-status-banner ${
            bootstrap.deliveryMode === 'live' ? 'stby-banner-calm' : 'stby-banner-neutral'
          }`}
        >
          <ShieldCheck size={17} aria-hidden="true" />
          <div>
            {bootstrap.deliveryMode === 'live'
              ? `${bootstrap.deliveryReason} Alerts send only if you start Standby and miss the deadline.`
              : 'Demo inbox mode: add a phone number below to test the flow. Add Twilio credentials on Render to send real SMS & WhatsApp messages.'}
          </div>
        </div>

        {setupError && (
          <div className="stby-status-banner stby-banner-error" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <div>
              <div style={{ fontWeight: 800 }}>Standby isn’t active</div>
              <div style={{ marginTop: 2 }}>{setupError}</div>
            </div>
          </div>
        )}

        {/* Trusted Contacts (Real Add / Verify / Delete) */}
        <section className="stby-card" aria-labelledby="stby-contact-heading">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div id="stby-contact-heading" className="stby-section-label">
              Trusted contact
            </div>
            <button
              type="button"
              className="stby-btn-quiet"
              style={{ padding: '2px 4px', minHeight: 28, textDecoration: 'none' }}
              onClick={() => {
                setShowAddForm((prev) => !prev);
                setContactError(null);
              }}
            >
              <UserPlus size={14} aria-hidden="true" />
              <span>{showAddForm ? 'Close' : 'Add contact'}</span>
            </button>
          </div>

          {contactNotice && (
            <div className="stby-status-banner stby-banner-calm" role="status">
              <CheckCircle2 size={16} aria-hidden="true" />
              <div>{contactNotice}</div>
            </div>
          )}

          {contactError && (
            <div className="stby-status-banner stby-banner-error" role="alert">
              <AlertCircle size={16} aria-hidden="true" />
              <div>{contactError}</div>
            </div>
          )}

          {showAddForm && (
            <div className="stby-inline-form">
              <div className="stby-field">
                <label htmlFor="stby-new-name" className="stby-label">
                  Contact name
                </label>
                <input
                  id="stby-new-name"
                  type="text"
                  className="stby-input"
                  placeholder="e.g. Priya Sharma"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  maxLength={80}
                />
              </div>
              <div className="stby-field">
                <label htmlFor="stby-new-phone" className="stby-label">
                  Mobile number (WhatsApp / SMS)
                </label>
                <input
                  id="stby-new-phone"
                  type="tel"
                  inputMode="tel"
                  className="stby-input"
                  placeholder="e.g. 9876543210 or +919876543210"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  maxLength={20}
                />
              </div>
              <div className="stby-field">
                <span className="stby-label">Preferred alert channel</span>
                <div className="stby-chip-grid" role="group" aria-label="Alert channel">
                  <button
                    type="button"
                    className={`stby-chip ${newChannel === 'whatsapp' ? 'selected' : ''}`}
                    onClick={() => setNewChannel('whatsapp')}
                    aria-pressed={newChannel === 'whatsapp'}
                  >
                    <span>WhatsApp</span>
                  </button>
                  <button
                    type="button"
                    className={`stby-chip ${newChannel === 'sms' ? 'selected' : ''}`}
                    onClick={() => setNewChannel('sms')}
                    aria-pressed={newChannel === 'sms'}
                  >
                    <span>SMS</span>
                  </button>
                </div>
              </div>
              <div className="stby-caption">
                {bootstrap.availableChannels?.[newChannel]
                  ? `We will send a 6-digit consent code via ${
                      newChannel === 'whatsapp' ? 'WhatsApp' : 'SMS'
                    } before arming Standby.`
                  : `Saved for testing in Simulated Inbox. Add Twilio ${
                      newChannel === 'whatsapp' ? 'WhatsApp' : 'SMS'
                    } credentials on Render to send real messages.`}
              </div>
              <div className="stby-inline-actions">
                <button
                  type="button"
                  className="stby-btn-secondary"
                  onClick={() => {
                    setShowAddForm(false);
                    setContactError(null);
                  }}
                  disabled={contactBusy}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="stby-btn-primary"
                  style={{ minHeight: 44 }}
                  onClick={handleAddContact}
                  disabled={contactBusy || newName.trim().length < 2 || newPhone.replace(/\D/g, '').length < 8}
                >
                  {contactBusy ? 'Saving…' : 'Save contact'}
                </button>
              </div>
            </div>
          )}

          {contacts.length === 0 ? (
            <div className="stby-card-muted">
              <div className="stby-caption">
                No trusted contact added yet. Add someone’s name and mobile number above to set up Standby.
              </div>
            </div>
          ) : (
            <div className="stby-radio-list" role="radiogroup" aria-label="Select one trusted contact">
              {contacts.map((c) => {
                const isSelected = c.id === effectiveContactId;
                return (
                  <div key={c.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div className={`stby-contact-row ${isSelected ? 'selected' : ''}`}>
                      <label className="stby-contact-pick">
                        <input
                          type="radio"
                          name="stby-contact"
                          checked={isSelected}
                          onChange={() => {
                            setContactId(c.id);
                            if (!c.isVerified) setVerifyingContactId(c.id);
                          }}
                        />
                        <div className="stby-contact-meta">
                          <div className="stby-label">{c.displayName}</div>
                          <div className="stby-caption">{c.destinationMasked}</div>
                          <div style={{ marginTop: 3 }}>
                            {c.isVerified ? (
                              <span className="stby-badge stby-badge-done">
                                {c.channel === 'whatsapp'
                                  ? 'Verified WhatsApp'
                                  : c.channel === 'sms'
                                  ? 'Verified SMS'
                                  : c.channel === 'email'
                                  ? 'Verified email'
                                  : 'Ready (demo inbox)'}
                              </span>
                            ) : (
                              <span className="stby-badge stby-badge-missed">
                                Verification pending
                              </span>
                            )}
                          </div>
                        </div>
                      </label>
                      <button
                        type="button"
                        className="stby-icon-danger"
                        onClick={() => handleDeleteContact(c.id)}
                        disabled={contactBusy}
                        aria-label={`Remove ${c.displayName}`}
                        title="Remove contact"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>

                    {!c.isVerified && verifyingContactId === c.id && (
                      <div className="stby-verify-box">
                        <div className="stby-caption">
                          Enter the 6-digit code sent to <strong>{c.destinationMasked}</strong>:
                        </div>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          className="stby-input"
                          placeholder="123456"
                          value={verifyCode}
                          onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          aria-label="6-digit verification code"
                        />
                        <div className="stby-inline-actions">
                          <button
                            type="button"
                            className="stby-btn-secondary"
                            onClick={() => handleResendCode(c.id)}
                            disabled={contactBusy}
                          >
                            Resend code
                          </button>
                          <button
                            type="button"
                            className="stby-btn-primary"
                            style={{ minHeight: 44 }}
                            onClick={() => handleVerifyContact(c.id)}
                            disabled={contactBusy || verifyCode.length !== 6}
                          >
                            Verify
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Deadline Picker */}
        <section className="stby-card" aria-labelledby="stby-deadline-heading">
          <div id="stby-deadline-heading" className="stby-section-label">
            Check-in deadline
          </div>
          <div className="stby-chip-grid" role="group" aria-label="Deadline duration presets">
            {durationOptions.map((opt) => (
              <button
                key={opt.seconds}
                type="button"
                className={`stby-chip ${
                  durationMode === 'preset' && selectedDurationSec === opt.seconds ? 'selected' : ''
                }`}
                onClick={() => {
                  setDurationMode('preset');
                  setSelectedDurationSec(opt.seconds);
                }}
                aria-pressed={durationMode === 'preset' && selectedDurationSec === opt.seconds}
              >
                <span>{opt.label}</span>
                <span className="stby-chip-sub">{opt.sub}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            className="stby-btn-quiet"
            onClick={() => setDurationMode(durationMode === 'custom' ? 'preset' : 'custom')}
          >
            {durationMode === 'custom' ? 'Use quick durations' : 'Pick a specific local time'}
          </button>

          {durationMode === 'custom' && (
            <div className="stby-field">
              <label htmlFor="stby-custom-deadline" className="stby-label">
                Check in by (local time)
              </label>
              <input
                id="stby-custom-deadline"
                type="datetime-local"
                className="stby-input"
                value={customDateTime}
                onChange={(e) => setCustomDateTime(e.target.value)}
              />
            </div>
          )}

          {previewDeadlineIso && (
            <div className="stby-caption">
              Deadline preview: <strong>{formatLocalTime(previewDeadlineIso)}</strong> (confirmed
              using Saathi server time in UTC when you start).
            </div>
          )}
        </section>

        {/* Required section title: "If I miss my check-in" */}
        <section className="stby-card" aria-labelledby="stby-if-missed-heading">
          <h2 id="stby-if-missed-heading" className="stby-card-heading">
            If I miss my check-in
          </h2>

          <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
            <legend className="stby-label" style={{ marginBottom: 6 }}>
              Should they call your phone?
            </legend>
            <div className="stby-radio-list">
              <label className={`stby-radio-card ${!allowCallback ? 'selected' : ''}`}>
                <input
                  type="radio"
                  name="stby-callback"
                  checked={!allowCallback}
                  onChange={() => setAllowCallback(false)}
                />
                <div>
                  <div className="stby-label">Do not call this phone</div>
                  <div className="stby-caption">
                    Default. Hides any call shortcut on the contact’s screen.
                  </div>
                </div>
              </label>

              <label className={`stby-radio-card ${allowCallback ? 'selected' : ''}`}>
                <input
                  type="radio"
                  name="stby-callback"
                  checked={allowCallback}
                  onChange={() => setAllowCallback(true)}
                />
                <div>
                  <div className="stby-label">You may try calling once</div>
                  <div className="stby-caption">
                    Only choose this if a ringing phone is safe for you.
                  </div>
                </div>
              </label>
            </div>
          </fieldset>

          <div className="stby-field">
            <label htmlFor="stby-next-step" className="stby-label">
              Short next-step instruction
            </label>
            <select
              id="stby-next-step"
              className="stby-select"
              value={nextStepCode}
              onChange={(e) => setNextStepCode(e.target.value)}
            >
              {presets.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          {nextStepCode === 'custom' && (
            <div className="stby-field">
              <label htmlFor="stby-custom-note" className="stby-label">
                Instruction for your contact (max 220 characters)
              </label>
              <textarea
                id="stby-custom-note"
                className="stby-textarea"
                maxLength={220}
                value={customInstruction}
                onChange={(e) => setCustomInstruction(e.target.value)}
                placeholder="Example: Text me a normal question and wait 10 minutes before checking with my flatmate."
              />
            </div>
          )}

          <label className="stby-toggle-row">
            <div>
              <div className="stby-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <MapPin size={14} aria-hidden="true" />
                <span>Include one-time location snapshot</span>
              </div>
              <div className="stby-caption">
                Off by default. Captures one timestamped snapshot now — never live tracking.
              </div>
            </div>
            <input
              type="checkbox"
              checked={shareLocation}
              onChange={(e) => handleToggleLocation(e.target.checked)}
              aria-label="Include one-time location snapshot"
            />
          </label>

          {locLoading && <div className="stby-caption">Capturing one-time snapshot…</div>}
          {locError && (
            <div className="stby-status-banner stby-banner-warn" role="alert">
              <AlertCircle size={16} aria-hidden="true" />
              <div>{locError}</div>
            </div>
          )}
          {shareLocation && locationSnapshot && (
            <div className="stby-card-muted">
              <div className="stby-caption">
                <strong>Snapshot captured:</strong> {locationSnapshot.label || 'Coordinates'}
              </div>
              <div className="stby-caption">
                {locationSnapshot.lat.toFixed(5)}, {locationSnapshot.lon.toFixed(5)} ·{' '}
                {formatLocalDateTime(locationSnapshot.capturedAtUtc)}
              </div>
            </div>
          )}
        </section>

        {/* Exact Preview before Start Standby */}
        <section className="stby-card-muted" aria-labelledby="stby-preview-heading">
          <div id="stby-preview-heading" className="stby-section-label">
            What your contact will see
          </div>
          <div>
            <div className="stby-preview-row">
              <span className="stby-preview-key">Recipient</span>
              <span className="stby-preview-val">
                {selectedContact ? selectedContact.displayName : 'None selected'}
              </span>
            </div>
            <div className="stby-preview-row">
              <span className="stby-preview-key">Notification preview</span>
              <span className="stby-preview-val">“Saathi Standby: Check-in missed”</span>
            </div>
            <div className="stby-preview-row">
              <span className="stby-preview-key">Call preference</span>
              <span className="stby-preview-val">
                {allowCallback ? 'You may try calling once' : 'Do not call this phone'}
              </span>
            </div>
            <div className="stby-preview-row">
              <span className="stby-preview-key">Next step</span>
              <span className="stby-preview-val">{effectiveInstructionText}</span>
            </div>
            <div className="stby-preview-row">
              <span className="stby-preview-key">Location</span>
              <span className="stby-preview-val">
                {shareLocation && locationSnapshot
                  ? `One-time snapshot (${formatLocalTime(locationSnapshot.capturedAtUtc)})`
                  : 'Not shared'}
              </span>
            </div>
          </div>
          <div className="stby-caption">
            Private details stay behind the expiring link — never inside notification previews.
          </div>
        </section>

        <button type="submit" className="stby-btn-primary" disabled={!canSubmit}>
          {submitting
            ? 'Confirming with server…'
            : setupError
            ? 'Retry Start Standby'
            : 'Start Standby'}
        </button>

        {bootstrap.demoMode && onOpenDemoInbox && (
          <button
            type="button"
            className="stby-btn-quiet"
            onClick={onOpenDemoInbox}
            style={{ alignSelf: 'center' }}
          >
            <Inbox size={15} aria-hidden="true" />
            <span>Open Demo Simulated Inbox</span>
          </button>
        )}

        {/* Real Check-in History */}
        {history.length > 0 && (
          <section className="stby-card" aria-labelledby="stby-history-heading">
            <div id="stby-history-heading" className="stby-section-label">
              Recent check-ins
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {history.slice(0, 5).map((item) => {
                const badge = HISTORY_BADGE_MAP[item.state];
                return (
                  <div key={item.id} className="stby-history-item">
                    <div style={{ minWidth: 0 }}>
                      <div className="stby-label" style={{ fontSize: '0.8rem' }}>
                        {item.contact.displayName}
                      </div>
                      <div className="stby-caption">
                        {formatLocalDateTime(item.deadlineUtc)}
                        {item.delivery.state === 'ACKNOWLEDGED_BY_CONTACT'
                          ? ' · Acknowledged'
                          : ''}
                      </div>
                    </div>
                    <span className={`stby-badge ${badge.cls}`}>{badge.label}</span>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </form>
    </div>
  );
};
