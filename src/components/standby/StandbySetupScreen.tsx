import React, { useMemo, useState } from 'react';
import { ArrowLeft, AlertCircle, MapPin, ShieldCheck, Inbox } from 'lucide-react';
import { deviceLocationService } from '../../services/deviceLocationService';
import { formatLocalTime, formatLocalDateTime } from '../../services/standbyApi';
import type {
  CreateStandbyInput,
  StandbyBootstrap,
  StandbyLocationSnapshot
} from '../../types/standby';
import './standby.css';

interface StandbySetupScreenProps {
  bootstrap: StandbyBootstrap;
  serverOffsetMs: number;
  submitting: boolean;
  setupError: string | null;
  onStart: (input: CreateStandbyInput) => void;
  onRetryBootstrap?: () => void;
  onBack: () => void;
  onOpenDemoInbox?: () => void;
}

export const StandbySetupScreen: React.FC<StandbySetupScreenProps> = ({
  bootstrap,
  serverOffsetMs,
  submitting,
  setupError,
  onStart,
  onBack,
  onOpenDemoInbox
}) => {
  const defaultPresetDuration = bootstrap.demoMode ? 60 : 900; // 1 min in demo, 15 min otherwise
  const [durationMode, setDurationMode] = useState<'preset' | 'custom'>('preset');
  const [selectedDurationSec, setSelectedDurationSec] = useState<number>(defaultPresetDuration);
  const [customDateTime, setCustomDateTime] = useState<string>(() => {
    const d = new Date(Date.now() + serverOffsetMs + 30 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });

  const contacts = useMemo(() => bootstrap.contacts ?? [], [bootstrap.contacts]);
  const presets = useMemo(() => bootstrap.presets ?? [], [bootstrap.presets]);

  const [contactId, setContactId] = useState<string>(contacts[0]?.id || '');

  // Explicit safe defaults required by spec:
  // - Default to "Do not call this phone"
  // - Share no location by default
  const [allowCallback, setAllowCallback] = useState<boolean>(false);
  const [shareLocation, setShareLocation] = useState<boolean>(false);
  const [locationSnapshot, setLocationSnapshot] = useState<StandbyLocationSnapshot | null>(null);
  const [locLoading, setLocLoading] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);

  const [nextStepCode, setNextStepCode] = useState<string>(
    presets[0]?.code || 'text_first'
  );
  const [customInstruction, setCustomInstruction] = useState<string>('');

  const selectedContact = contacts.find((c) => c.id === contactId) || null;
  const selectedPreset = presets.find((p) => p.code === nextStepCode);

  const durationOptions = useMemo(() => {
    const list = [
      { label: '1 min', sub: 'Demo', seconds: 60 },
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
    if (!contactId) return;

    const input: CreateStandbyInput = {
      contactId,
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
    Boolean(contactId) &&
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
        {bootstrap.deliveryMode === 'simulated' && (
          <span className="stby-badge stby-badge-sim">Demo inbox</span>
        )}
      </header>

      <form className="stby-scroll" onSubmit={handleSubmit}>
        <div className="stby-status-banner stby-banner-neutral">
          <ShieldCheck size={17} aria-hidden="true" />
          <div>
            Sends nothing unless you start it and miss the deadline. Standby does not detect
            assaults, replace SOS, or dispatch emergency services.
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

        {/* Single Trusted Contact */}
        <section className="stby-card" aria-labelledby="stby-contact-heading">
          <div id="stby-contact-heading" className="stby-section-label">
            Trusted contact
          </div>
          {contacts.length === 0 ? (
            <div className="stby-caption">
              No verified or allow-listed contacts are available yet.
            </div>
          ) : (
            <div className="stby-field">
              <label htmlFor="stby-contact-select" className="stby-label">
                Choose one recipient
              </label>
              <select
                id="stby-contact-select"
                className="stby-select"
                value={contactId}
                onChange={(e) => setContactId(e.target.value)}
              >
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName} — {c.destinationMasked}
                  </option>
                ))}
              </select>
              <div className="stby-caption">
                {bootstrap.deliveryMode === 'simulated'
                  ? 'Demo mode: alerts go to the clearly labelled Simulated Inbox (no real email/SMS sent).'
                  : 'Verified allow-listed test email recipient.'}
              </div>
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
            Private details (instructions, optional snapshot) stay behind the expiring link — never
            inside notification previews.
          </div>
        </section>

        <button type="submit" className="stby-btn-primary" disabled={!canSubmit}>
          {submitting ? 'Confirming with server…' : setupError ? 'Retry Start Standby' : 'Start Standby'}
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
      </form>
    </div>
  );
};
