import React, { useState } from 'react';
import { X, History, AlertTriangle, UserCheck, MapPin, Phone, Calendar } from 'lucide-react';
import { MOCK_INCIDENT_HISTORY } from '../data/mockScenarios';
import type { IncidentRecord } from '../types';

interface IncidentContinuityModalProps {
  onClose: () => void;
  piiMasked: boolean;
}

export const IncidentContinuityModal: React.FC<IncidentContinuityModalProps> = ({ onClose, piiMasked }) => {
  const [incidents] = useState<IncidentRecord[]>(MOCK_INCIDENT_HISTORY);
  const [patternVerified, setPatternVerified] = useState<boolean>(false);

  return (
    <div className="modal-overlay">
      <div className="modal-content-lg">
        <div className="modal-header">
          <div className="modal-title-wrap">
            <History size={22} color="#f59e0b" />
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 800 }}>INCIDENT CONTINUITY & PATTERN RECOGNITION</h2>
              <div style={{ fontSize: '0.75rem', color: '#5C6560' }}>
                Preserving response history across call drops &amp; correlating repeat incidents (HMAC-SHA256 masked caller view)
              </div>
            </div>
          </div>
          <button className="close-modal-btn" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Repeat Caller Alert Banner */}
          <div
            style={{
              background: '#FEF3C7',
              border: '1px solid rgba(217, 119, 6, 0.4)',
              borderRadius: '10px',
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertTriangle size={17} color="#D97706" />
                <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#92400E' }}>
                  DEMO CORRELATION VIEW — REPEAT PATTERN EXAMPLE
                </span>
              </div>

              <span
                style={{
                  fontSize: '0.68rem',
                  padding: '2px 8px',
                  borderRadius: '6px',
                  background: '#FFFFFF',
                  color: '#92400E',
                  border: '1px solid rgba(217, 119, 6, 0.35)',
                  fontWeight: 700
                }}
              >
                Sample 30-day window
              </span>
            </div>

            <p style={{ fontSize: '0.79rem', color: '#78350F', lineHeight: 1.5, margin: 0 }}>
              Example masked caller (<strong>{piiMasked ? '+91 98*** **412' : 'Verification required'}</strong>) illustrates how backend HMAC-SHA256 hash linkage surfaces prior incidents without exposing raw phone numbers. Backend database correlation endpoint is required for live production history.
            </p>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderTop: '1px solid rgba(217, 119, 6, 0.25)',
                paddingTop: '8px',
                flexWrap: 'wrap',
                gap: '6px'
              }}
            >
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.76rem', color: '#78350F', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={patternVerified}
                  onChange={(e) => setPatternVerified(e.target.checked)}
                />
                <span>Operator verification: Confirm linkage to historical case #DEL-2026-89104</span>
              </label>

              {patternVerified && (
                <span style={{ fontSize: '0.72rem', color: '#344E41', fontWeight: 700 }}>
                  ✓ Verified by Operator
                </span>
              )}
            </div>
          </div>

          {/* Incident Timeline Cards */}
          <div>
            <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#222925', marginBottom: '10px' }}>
              Sample Historical Records (Masked)
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {incidents.map((inc) => (
                <div
                  key={inc.id}
                  style={{
                    background: '#FCFBF7',
                    border: '1px solid rgba(34, 41, 37, 0.1)',
                    borderRadius: '10px',
                    padding: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontFamily: 'var(--saathi-mono)', fontWeight: 700, color: '#222925', fontSize: '0.82rem' }}>
                        Case {inc.caseId}
                      </span>
                      <span
                        className={`saathi-badge ${inc.urgency === 'CRITICAL' ? 'p1' : inc.urgency === 'SEVERE' ? 'p2' : 'p3'}`}
                      >
                        {inc.urgency}
                      </span>
                      <span style={{ fontSize: '0.7rem', color: '#5C6560' }}>{inc.status}</span>
                    </div>

                    <div style={{ fontSize: '0.72rem', color: '#5C6560', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <Calendar size={13} />
                      <span>{inc.timestamp}</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '0.76rem', color: '#5C6560' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <MapPin size={13} color="#FF6F59" />
                      <span>{inc.locationArea}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <Phone size={13} color="#5C6560" />
                      <span>{inc.callerPhoneMasked}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <UserCheck size={13} color="#588157" />
                      <span>{inc.officerAssigned}</span>
                    </div>
                  </div>

                  <div style={{ fontSize: '0.78rem', color: '#222925', background: '#FFFFFF', border: '1px solid rgba(34,41,37,0.08)', padding: '8px 10px', borderRadius: '7px' }}>
                    {inc.continuityNotes}
                  </div>

                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {inc.keyPhrases.map((phrase, idx) => (
                      <span
                        key={idx}
                        style={{
                          fontSize: '0.68rem',
                          background: '#EDF3F1',
                          padding: '2px 8px',
                          borderRadius: '5px',
                          color: '#344E41'
                        }}
                      >
                        “{phrase}”
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
