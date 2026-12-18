import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  WifiOff,
  Clock,
  Inbox,
  RefreshCw,
  PhoneOff
} from 'lucide-react';
import { formatLocalTime, formatLocalDateTime, formatCountdown } from '../../services/standbyApi';
import type { StandbyDeliveryState, StandbySession, StandbySessionState } from '../../types/standby';
import './standby.css';

interface StandbyActiveScreenProps {
  session: StandbySession;
  serverOffsetMs: number;
  demoMode: boolean;
  isOnline: boolean;
  busyAction: 'checkin' | 'end' | 'refresh' | null;
  actionError: string | null;
  onCheckIn: () => void;
  onEnd: () => void;
  onRefresh: () => void;
  onStartAnother: () => void;
  onBack: () => void;
  onOpenDemoInbox?: () => void;
}

const SESSION_LABELS: Record<StandbySessionState, string> = {
  ACTIVE: 'Active',
  CHECKED_IN: 'Checked in',
  ENDED: 'Ended',
  MISSED: 'Missed'
};

function getDeliveryLabel(state: StandbyDeliveryState, mode: 'live' | 'simulated'): string {
  switch (state) {
    case 'NOT_QUEUED':
      return 'Nothing sent';
    case 'QUEUED':
      return 'Queued';
    case 'ACCEPTED_BY_PROVIDER':
      return 'Accepted by provider';
    case 'DELIVERY_CONFIRMED':
      return mode === 'simulated' ? 'Simulated inbox delivery' : 'Delivery confirmed';
    case 'DELIVERY_FAILED':
      return 'Delivery failed';
    case 'ACKNOWLEDGED_BY_CONTACT':
      return 'Acknowledged by contact';
    default:
      return state;
  }
}

export const StandbyActiveScreen: React.FC<StandbyActiveScreenProps> = ({
  session,
  serverOffsetMs,
  demoMode,
  isOnline,
  busyAction,
  actionError,
  onCheckIn,
  onEnd,
  onRefresh,
  onStartAnother,
  onBack,
  onOpenDemoInbox
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now() + serverOffsetMs);
  const [confirmingEnd, setConfirmingEnd] = useState(false);

  // Quiet informational countdown only — NEVER triggers expiry or sends alerts
  useEffect(() => {
    if (session.state !== 'ACTIVE') return;
    const id = window.setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, [session.state, serverOffsetMs]);

  const deadlineMs = Date.parse(session.deadlineUtc);
  const remainingMs = Number.isFinite(deadlineMs) ? deadlineMs - nowMs : 0;
  const deadlineTimeLabel = formatLocalTime(session.deadlineUtc);

  const badgeClass =
    session.state === 'ACTIVE'
      ? 'stby-badge-active'
      : session.state === 'CHECKED_IN'
      ? 'stby-badge-done'
      : session.state === 'ENDED'
      ? 'stby-badge-ended'
      : session.delivery.state === 'DELIVERY_FAILED'
      ? 'stby-badge-failed'
      : 'stby-badge-missed';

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
            <div className="stby-subtitle">{session.contact.displayName}</div>
          </div>
        </div>
        <button
          type="button"
          className="stby-back-btn"
          onClick={onRefresh}
          disabled={busyAction !== null}
          aria-label="Refresh status from server"
        >
          <RefreshCw size={16} />
        </button>
      </header>

      <div className="stby-scroll">
        {/* Offline status notice */}
        {!isOnline && (
          <div className="stby-status-banner stby-banner-warn" role="status" aria-live="polite">
            <WifiOff size={18} aria-hidden="true" />
            <div>
              <strong>This phone is offline.</strong> Check-ins or cancellations cannot reach Saathi
              until you reconnect, and the alert may still go out.
            </div>
          </div>
        )}

        {/* Honest failed action notice */}
        {actionError && (
          <div className="stby-status-banner stby-banner-error" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <div>
              <div style={{ fontWeight: 800 }}>Not confirmed by Saathi</div>
              <div style={{ marginTop: 2 }}>{actionError}</div>
            </div>
          </div>
        )}

        {/* ACTIVE state */}
        {session.state === 'ACTIVE' && (
          <>
            <div className="stby-deadline-hero" role="region" aria-label="Active check-in deadline">
              <span className={`stby-badge ${badgeClass}`}>
                <Clock size={12} aria-hidden="true" />
                {SESSION_LABELS[session.state]}
              </span>
              <h1 className="stby-deadline-time">Check in by {deadlineTimeLabel}</h1>
              <div className="stby-countdown" aria-live="off">
                {remainingMs > 0
                  ? formatCountdown(remainingMs)
                  : 'Deadline reached — waiting for server confirmation…'}
              </div>
            </div>

            <div className="stby-status-banner stby-banner-calm">
              <CheckCircle2 size={18} aria-hidden="true" />
              <div>Your contact can still be notified if this phone goes offline.</div>
            </div>

            <button
              type="button"
              className="stby-btn-primary"
              onClick={onCheckIn}
              disabled={busyAction !== null}
            >
              {busyAction === 'checkin' ? 'Confirming check-in…' : 'Check in now'}
            </button>

            {confirmingEnd ? (
              <div className="stby-confirm-box" role="alertdialog" aria-labelledby="confirm-end-title">
                <div id="confirm-end-title" className="stby-card-heading">
                  End Standby now?
                </div>
                <div className="stby-caption">
                  If Saathi confirms before {deadlineTimeLabel}, no notification will be sent to{' '}
                  {session.contact.displayName}.
                </div>
                <div className="stby-confirm-actions">
                  <button
                    type="button"
                    className="stby-btn-secondary"
                    onClick={() => setConfirmingEnd(false)}
                    disabled={busyAction !== null}
                  >
                    Keep active
                  </button>
                  <button
                    type="button"
                    className="stby-btn-primary"
                    onClick={() => {
                      setConfirmingEnd(false);
                      onEnd();
                    }}
                    disabled={busyAction !== null}
                  >
                    {busyAction === 'end' ? 'Ending…' : 'Confirm end'}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="stby-btn-secondary"
                onClick={() => setConfirmingEnd(true)}
                disabled={busyAction !== null}
              >
                End Standby
              </button>
            )}
          </>
        )}

        {/* CHECKED_IN completed state */}
        {session.state === 'CHECKED_IN' && (
          <div className="stby-card">
            <span className={`stby-badge ${badgeClass}`} style={{ alignSelf: 'flex-start' }}>
              <CheckCircle2 size={12} aria-hidden="true" />
              Checked in
            </span>
            <h1 className="stby-card-heading">You checked in before the deadline</h1>
            <div className="stby-body-text">
              Confirmed by Saathi at {formatLocalDateTime(session.resolvedAtUtc || session.updatedAtUtc)}.
              No alert was sent to {session.contact.displayName}.
            </div>
            <button type="button" className="stby-btn-primary" onClick={onStartAnother}>
              Set up another Standby
            </button>
          </div>
        )}

        {/* ENDED completed state */}
        {session.state === 'ENDED' && (
          <div className="stby-card">
            <span className={`stby-badge ${badgeClass}`} style={{ alignSelf: 'flex-start' }}>
              Ended
            </span>
            <h1 className="stby-card-heading">Standby ended</h1>
            <div className="stby-body-text">
              Ended at {formatLocalDateTime(session.resolvedAtUtc || session.updatedAtUtc)} before
              the deadline. Nothing was sent to {session.contact.displayName}.
            </div>
            <button type="button" className="stby-btn-primary" onClick={onStartAnother}>
              Set up another Standby
            </button>
          </div>
        )}

        {/* MISSED state (delivery status tracked separately!) */}
        {session.state === 'MISSED' && (
          <div className="stby-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className={`stby-badge ${badgeClass}`}>
                <Clock size={12} aria-hidden="true" />
                Missed
              </span>
              {session.delivery.mode === 'simulated' && (
                <span className="stby-badge stby-badge-sim">Simulated inbox</span>
              )}
            </div>

            <h1 className="stby-card-heading">
              {session.delivery.state === 'ACKNOWLEDGED_BY_CONTACT'
                ? 'Contact acknowledged receipt'
                : session.delivery.state === 'DELIVERY_FAILED'
                ? 'Alert delivery failed'
                : 'Check-in missed'}
            </h1>

            <div className="stby-body-text">
              {session.delivery.state === 'ACKNOWLEDGED_BY_CONTACT'
                ? `${session.contact.displayName} acknowledged receiving the missed check-in alert${
                    session.delivery.acknowledgedAtUtc
                      ? ` at ${formatLocalDateTime(session.delivery.acknowledgedAtUtc)}`
                      : ''
                  }. This does not confirm that you are safe or that help has arrived.`
                : session.delivery.state === 'DELIVERY_FAILED'
                ? `The alert could not be delivered after retries${
                    session.delivery.error ? ` (${session.delivery.error})` : ''
                  }. No automatic call or emergency escalation was made.`
                : session.delivery.state === 'QUEUED'
                ? 'Your check-in deadline passed and the alert is queued on Saathi’s server. No acknowledgment has arrived yet.'
                : 'Your contact has not acknowledged receipt yet. An expired timer or sent alert does not guarantee a response.'}
            </div>

            <button type="button" className="stby-btn-secondary" onClick={onStartAnother}>
              Set up a new Standby
            </button>
          </div>
        )}

        {/* Separate Session State vs Delivery State panel */}
        <section className="stby-card" aria-label="Standby status details">
          <div className="stby-section-label">Status</div>
          <div className="stby-state-grid">
            <div className="stby-state-cell">
              <span className="stby-state-label">Session state</span>
              <span className="stby-state-value">{SESSION_LABELS[session.state]}</span>
            </div>
            <div className="stby-state-cell">
              <span className="stby-state-label">Delivery state</span>
              <span className="stby-state-value">
                {getDeliveryLabel(session.delivery.state, session.delivery.mode)}
              </span>
            </div>
          </div>

          <div className="stby-card-muted">
            <div className="stby-preview-row">
              <span className="stby-preview-key">Call rule</span>
              <span className="stby-preview-val" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                {!session.consent.allowCallback && <PhoneOff size={13} aria-hidden="true" />}
                {session.consent.allowCallback ? 'May try calling once' : 'Do not call this phone'}
              </span>
            </div>
            <div className="stby-preview-row">
              <span className="stby-preview-key">Instruction</span>
              <span className="stby-preview-val">{session.consent.nextStepText}</span>
            </div>
            <div className="stby-preview-row">
              <span className="stby-preview-key">Location</span>
              <span className="stby-preview-val">
                {session.consent.shareLocation && session.consent.locationSnapshot
                  ? `Snapshot (${formatLocalTime(session.consent.locationSnapshot.capturedAtUtc)})`
                  : 'Not shared'}
              </span>
            </div>
          </div>

          <div className="stby-timeline" aria-label="Session timeline">
            <div className="stby-timeline-item">
              <span className="stby-timeline-dot done" aria-hidden="true" />
              <div className="stby-caption">
                <strong>Started:</strong> {formatLocalDateTime(session.createdAtUtc)}
              </div>
            </div>
            <div className="stby-timeline-item">
              <span
                className={`stby-timeline-dot ${
                  session.state === 'MISSED' ? 'warn' : session.state === 'ACTIVE' ? '' : 'done'
                }`}
                aria-hidden="true"
              />
              <div className="stby-caption">
                <strong>Deadline:</strong> {formatLocalDateTime(session.deadlineUtc)}
              </div>
            </div>
            {session.state === 'MISSED' && (
              <div className="stby-timeline-item">
                <span
                  className={`stby-timeline-dot ${
                    session.delivery.state === 'DELIVERY_FAILED'
                      ? 'err'
                      : session.delivery.state === 'QUEUED'
                      ? 'warn'
                      : 'done'
                  }`}
                  aria-hidden="true"
                />
                <div className="stby-caption">
                  <strong>Delivery:</strong>{' '}
                  {getDeliveryLabel(session.delivery.state, session.delivery.mode)}
                  {session.delivery.providerAcceptedAtUtc
                    ? ` (${formatLocalTime(session.delivery.providerAcceptedAtUtc)})`
                    : ''}
                </div>
              </div>
            )}
            {session.delivery.acknowledgedAtUtc && (
              <div className="stby-timeline-item">
                <span className="stby-timeline-dot done" aria-hidden="true" />
                <div className="stby-caption">
                  <strong>Contact acknowledged:</strong>{' '}
                  {formatLocalDateTime(session.delivery.acknowledgedAtUtc)}
                </div>
              </div>
            )}
          </div>
        </section>

        {demoMode && onOpenDemoInbox && (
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
      </div>
    </div>
  );
};
