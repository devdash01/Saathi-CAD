import React, { useEffect, useState, useCallback } from 'react';
import { X, RefreshCw, Inbox, ExternalLink } from 'lucide-react';
import { standbyApi, formatLocalDateTime, StandbyApiError } from '../../services/standbyApi';
import type { StandbySimulatedMessage } from '../../types/standby';
import './standby.css';

interface StandbyDemoInboxModalProps {
  onClose: () => void;
  onOpenRecipientPath?: (token: string) => void;
}

export const StandbyDemoInboxModal: React.FC<StandbyDemoInboxModalProps> = ({
  onClose,
  onOpenRecipientPath
}) => {
  const [messages, setMessages] = useState<StandbySimulatedMessage[]>([]);
  const [note, setNote] = useState<string>('Demo simulated inbox only. Items here were NOT sent as real email or SMS.');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadInbox = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await standbyApi.listDemoInbox();
      setMessages(res.messages);
      setNote(res.note);
    } catch (err) {
      setError(err instanceof StandbyApiError ? err.message : 'Could not load demo inbox.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInbox();
  }, [loadInbox]);

  const extractToken = (path: string): string | null => {
    const match = path.match(/\/standby\/r\/([A-Za-z0-9_-]+)/);
    return match ? match[1] : null;
  };

  return (
    <div className="stby-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="demo-inbox-title">
      <div className="stby-modal-sheet">
        <div className="stby-header" style={{ paddingTop: 14 }}>
          <div className="stby-header-left">
            <Inbox size={18} color="#0f766e" aria-hidden="true" />
            <div>
              <div id="demo-inbox-title" className="stby-title">Simulated Inbox (Demo Only)</div>
              <div className="stby-subtitle">Not a real email or SMS delivery</div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="stby-back-btn"
              onClick={loadInbox}
              aria-label="Refresh demo inbox"
            >
              <RefreshCw size={16} />
            </button>
            <button
              type="button"
              className="stby-back-btn"
              onClick={onClose}
              aria-label="Close demo inbox"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="stby-scroll">
          <div className="stby-status-banner stby-banner-neutral">
            <div>{note}</div>
          </div>

          {loading && <div className="stby-body-text">Loading simulated inbox…</div>}

          {error && (
            <div className="stby-status-banner stby-banner-error" role="alert">
              <div>{error}</div>
            </div>
          )}

          {!loading && !error && messages.length === 0 && (
            <div className="stby-card-muted">
              <div className="stby-card-heading">No missed check-in alerts yet</div>
              <div className="stby-caption">
                When a Standby session passes its deadline without a server-confirmed check-in, its
                privacy-safe notification preview appears here.
              </div>
            </div>
          )}

          {messages.map((msg) => {
            const token = extractToken(msg.recipientPath);
            return (
              <div key={msg.id} className="stby-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div>
                    <div className="stby-card-heading">{msg.previewSubject}</div>
                    <div className="stby-caption">
                      To: {msg.recipientName} ({msg.recipientDestinationMasked})
                    </div>
                  </div>
                  <span className="stby-badge stby-badge-sim">Simulated</span>
                </div>

                <div className="stby-caption">Received {formatLocalDateTime(msg.receivedAtUtc)}</div>

                <div
                  className="stby-card-muted"
                  style={{ whiteSpace: 'pre-wrap', fontSize: '0.76rem', color: '#1e293b' }}
                >
                  {msg.previewBody}
                </div>

                {token && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {onOpenRecipientPath ? (
                      <button
                        type="button"
                        className="stby-btn-primary"
                        onClick={() => {
                          onClose();
                          onOpenRecipientPath(token);
                        }}
                      >
                        <ExternalLink size={16} aria-hidden="true" />
                        <span>Open Recipient View</span>
                      </button>
                    ) : null}
                    <a
                      href={msg.recipientPath}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="stby-btn-secondary"
                      style={{ textDecoration: 'none' }}
                    >
                      Open in New Tab
                    </a>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
