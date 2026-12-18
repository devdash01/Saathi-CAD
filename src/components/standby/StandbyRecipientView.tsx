import React, { useEffect, useState, useCallback } from 'react';
import { PhoneOff, Phone, MapPin, CheckCircle2, AlertCircle, Clock, ArrowLeft } from 'lucide-react';
import { standbyApi, formatLocalDateTime, StandbyApiError } from '../../services/standbyApi';
import type { StandbyRecipientView as RecipientViewData } from '../../types/standby';
import './standby.css';

interface StandbyRecipientViewProps {
  token: string;
  onExit?: () => void;
}

export const StandbyRecipientView: React.FC<StandbyRecipientViewProps> = ({ token, onExit }) => {
  const [data, setData] = useState<RecipientViewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [ackError, setAckError] = useState<string | null>(null);

  const loadView = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await standbyApi.getRecipientView(token);
      setData(res);
    } catch (err) {
      if (err instanceof StandbyApiError) {
        setError({ code: err.code, message: err.message });
      } else {
        setError({ code: 'UNKNOWN', message: 'Could not load this Standby alert.' });
      }
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadView();
  }, [loadView]);

  const handleAcknowledge = async () => {
    setSubmitting(true);
    setAckError(null);
    try {
      const updated = await standbyApi.acknowledgeRecipient(token);
      setData(updated);
    } catch (err) {
      if (err instanceof StandbyApiError) {
        setAckError(err.message);
      } else {
        setAckError('Could not confirm acknowledgment. Please check your connection and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="stby-standalone-shell">
      <main className="stby-standalone-card" aria-label="Saathi Standby Recipient View">
        <header className="stby-header">
          <div className="stby-header-left">
            {onExit && (
              <button
                type="button"
                className="stby-back-btn"
                onClick={onExit}
                aria-label="Back to Saathi"
              >
                <ArrowLeft size={18} />
              </button>
            )}
            <div>
              <div className="stby-title">Saathi Standby</div>
              <div className="stby-subtitle">Trusted contact view</div>
            </div>
          </div>
          {data?.deliveryMode === 'simulated' && (
            <span className="stby-badge stby-badge-sim">Demo simulation</span>
          )}
        </header>

        <div className="stby-scroll">
          {loading && (
            <div className="stby-card" role="status" aria-live="polite">
              <div className="stby-card-heading">Loading check-in details…</div>
              <div className="stby-caption">Opening this link does not acknowledge the alert.</div>
            </div>
          )}

          {!loading && error && (
            <div className="stby-card" role="alert">
              <div className="stby-status-banner stby-banner-error">
                <AlertCircle size={18} aria-hidden="true" />
                <div>
                  <div style={{ fontWeight: 800, marginBottom: 4 }}>
                    {error.code === 'LINK_EXPIRED' ? 'This link has expired' : 'Link unavailable'}
                  </div>
                  <div>{error.message}</div>
                </div>
              </div>
              {error.code !== 'INVALID_LINK' && error.code !== 'LINK_EXPIRED' && (
                <button type="button" className="stby-btn-secondary" onClick={loadView}>
                  Try again
                </button>
              )}
            </div>
          )}

          {!loading && !error && data && (
            <>
              <div className="stby-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="stby-badge stby-badge-missed">
                    <Clock size={12} aria-hidden="true" />
                    Missed check-in
                  </span>
                  {data.acknowledged && (
                    <span className="stby-badge stby-badge-done">
                      <CheckCircle2 size={12} aria-hidden="true" />
                      Receipt acknowledged
                    </span>
                  )}
                </div>

                <h1 className="stby-recipient-headline">{data.headline}</h1>

                <div className="stby-caption">
                  Deadline passed: {formatLocalDateTime(data.missedAtUtc)}
                </div>
              </div>

              {/* Callback choice and next-step instruction MUST sit above any optional detail */}
              <section className="stby-instruction-box" aria-label="Instructions chosen by user">
                <div className="stby-section-label">Instructions</div>
                <div className="stby-no-call-line">
                  {data.allowCallback ? (
                    <>
                      <Phone size={18} color="#0f766e" aria-hidden="true" />
                      <span>You may try calling this phone once.</span>
                    </>
                  ) : (
                    <>
                      <PhoneOff size={18} color="#0f172a" aria-hidden="true" />
                      <span>Do not call this phone</span>
                    </>
                  )}
                </div>
                <div className="stby-next-step-text">{data.nextStepText}</div>
                {!data.allowCallback && (
                  <div className="stby-caption">
                    No call shortcut is shown because the user asked not to be called.
                  </div>
                )}
              </section>

              {/* Primary action or truthful acknowledgment confirmation */}
              {data.acknowledged ? (
                <div className="stby-status-banner stby-banner-calm" role="status" aria-live="polite">
                  <CheckCircle2 size={18} aria-hidden="true" />
                  <div>
                    <div style={{ fontWeight: 800 }}>
                      Receipt acknowledged. This doesn’t mean help has arrived.
                    </div>
                    {data.acknowledgedAtUtc && (
                      <div className="stby-caption" style={{ color: '#115e59', marginTop: 4 }}>
                        Recorded at {formatLocalDateTime(data.acknowledgedAtUtc)}.
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="stby-card">
                  {ackError && (
                    <div className="stby-status-banner stby-banner-error" role="alert">
                      <AlertCircle size={18} aria-hidden="true" />
                      <div>{ackError}</div>
                    </div>
                  )}
                  <button
                    type="button"
                    className="stby-btn-primary"
                    onClick={handleAcknowledge}
                    disabled={submitting}
                  >
                    {submitting ? 'Confirming…' : 'Acknowledge receipt'}
                  </button>
                  <div className="stby-caption" style={{ textAlign: 'center' }}>
                    This lets the sender know you saw this alert. It does not confirm safety or dispatch help.
                  </div>
                </div>
              )}

              {/* Optional shared details strictly below instruction & ack */}
              {data.shareLocation && data.locationSnapshot && (
                <section className="stby-card" aria-label="One-time location snapshot">
                  <div className="stby-section-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <MapPin size={13} aria-hidden="true" />
                    <span>One-time location snapshot (not live)</span>
                  </div>
                  <div className="stby-body-text" style={{ fontWeight: 700 }}>
                    {data.locationSnapshot.label || 'Shared coordinates'}
                  </div>
                  <div className="stby-caption">
                    {data.locationSnapshot.lat.toFixed(5)}, {data.locationSnapshot.lon.toFixed(5)}
                    {data.locationSnapshot.accuracyMeters
                      ? ` (±${data.locationSnapshot.accuracyMeters}m)`
                      : ''}
                  </div>
                  <div className="stby-caption">
                    Captured {formatLocalDateTime(data.locationSnapshot.capturedAtUtc)}
                  </div>
                </section>
              )}

              <div className="stby-caption" style={{ textAlign: 'center', paddingTop: 4 }}>
                This link is narrowly scoped and expires {formatLocalDateTime(data.tokenExpiresAtUtc)}.
                Saathi Standby does not automatically dispatch emergency services.
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
};
