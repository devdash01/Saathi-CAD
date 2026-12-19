import React, { useMemo, useState } from 'react';
import {
  ShieldAlert,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  Lock,
  Send,
  ShieldCheck,
  XCircle
} from 'lucide-react';
import { saathiEngine } from '../../services/triageEngine';
import type { AgencyDispatchState, StructuredTriage, UrgencyLevel } from '../../types';
import type { EmergencyReport } from '../../types/report';

interface TriageSafetyInsightsProps {
  rawCallerText: string;
  extractedLocation: string;
  triage: StructuredTriage;
  agencies: AgencyDispatchState;
  activeReport?: EmergencyReport;
  reportCode: string;
  onOverridePriority?: (newLevel: UrgencyLevel, reason: string) => void;
  onSendCustomQuestion?: (hinglish: string, english?: string) => void;
  onOpenContinuity?: () => void;
}

const UNKNOWN_LABELS: Record<string, string> = {
  location: 'Exact location / address confirmed?',
  location_unconfirmed: 'Location landmark verified?',
  is_danger_happening_now: 'Is danger happening right now?',
  weapon_unknown: 'Is a weapon involved?',
  children_present_unknown: 'Are children present with the caller?'
};

export const TriageSafetyInsights: React.FC<TriageSafetyInsightsProps> = ({
  rawCallerText,
  extractedLocation,
  triage,
  agencies,
  activeReport,
  reportCode,
  onOverridePriority,
  onSendCustomQuestion,
  onOpenContinuity
}) => {
  const [openSections, setOpenSections] = useState({
    unknowns: true,
    evidence: false,
    override: false,
    safesignal: true,
    handoff: false
  });
  const [manualChecks, setManualChecks] = useState<Record<string, boolean>>({});
  const [overrideLevel, setOverrideLevel] = useState<UrgencyLevel>('CRITICAL');
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideFeedback, setOverrideFeedback] = useState<string | null>(null);
  const [customQuestion, setCustomQuestion] = useState('');
  const [copiedHandoff, setCopiedHandoff] = useState(false);

  const toggle = (key: keyof typeof openSections) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  // Real deterministic engine assessment
  const assessment = useMemo(() => {
    if (!rawCallerText.trim()) return null;
    return saathiEngine.assess(rawCallerText, {}, {});
  }, [rawCallerText]);

  // Real SafeSignal 10-rule live validator
  const safeSignalCheck = useMemo(() => {
    const q = customQuestion.trim();
    if (!q) return null;
    return saathiEngine.check(q, {
      comm_mode: assessment?.indirect?.flag ? 'yes_no_only' : 'normal',
      callback_safe: 'no',
      text_safe: 'no'
    });
  }, [customQuestion, assessment?.indirect?.flag]);

  const isCodedCall = Boolean(assessment?.indirect?.flag);
  const denialReason = assessment?.indirect?.reasons?.find((r: any) => r.id === 'denial_with_distress');
  const isFloorLocked = Boolean(assessment && assessment.floor !== 'Low');
  const hasSuppressedNegations = Boolean(assessment?.suppressed && assessment.suppressed.length > 0);

  const unresolvedItems = useMemo(() => {
    const fromEngine = (assessment?.unresolved || []).map((k: string) => ({
      id: k,
      label: UNKNOWN_LABELS[k] || k.replace(/_/g, ' ')
    }));
    const baseline = [
      { id: 'safe_to_speak', label: 'Is caller safe to speak freely?' },
      { id: 'medical_needed', label: 'Is medical assistance (108) required?' },
      { id: 'resource_dispatched', label: 'Has an emergency unit been dispatched?' }
    ];
    const seen = new Set(fromEngine.map((i: { id: string }) => i.id));
    return [...fromEngine, ...baseline.filter((b) => !seen.has(b.id))];
  }, [assessment?.unresolved]);

  const handoffBrief = useMemo(() => {
    const lines = [
      `SAATHI 181 — SAFE HANDOFF BRIEF`,
      `Incident ID: ${reportCode}`,
      `Timestamp: ${new Date().toLocaleString('en-IN')}`,
      `Effective Priority: ${assessment?.urgency || triage.urgencyLevel} (Floor: ${assessment?.floor || 'Low'})`,
      `Threat Category: ${assessment?.threat_type || 'under_review'}`,
      `Coded-Call Indicator: ${isCodedCall ? 'YES — Do NOT ask caller to explain; Yes/No only.' : 'No'}`,
      `Location: ${extractedLocation || assessment?.location?.phrase || 'Unknown / Pending verification'}`,
      `Caller PII Status: Masked (Zero plaintext phone shared by default)`,
      `Key Evidence: ${
        (assessment?.evidence || []).slice(0, 5).map((e: any) => `"${e.text}" (${e.why})`).join('; ') || 'None extracted'
      }`,
      `Still Unknown: ${unresolvedItems.filter((u) => !manualChecks[u.id]).map((u) => u.label).join('; ') || 'None flagged'}`,
      `Safety Precautions: ${
        isCodedCall ? 'Silent/Yes-No only. Avoid callback or loud prompts.' : 'Verify callback safety before dialing back.'
      }`,
      `Agency Status: Police 112=${agencies.police.status} | Ambulance 108=${agencies.medical.status} | Sakhi 181=${agencies.shelter.status} | DLSA=${agencies.legalAid.status}`
    ];
    return lines.join('\n');
  }, [reportCode, assessment, triage.urgencyLevel, isCodedCall, extractedLocation, unresolvedItems, manualChecks, agencies]);

  const handleApplyOverride = () => {
    if (!overrideReason.trim()) {
      setOverrideFeedback('A written justification is required for the audit log.');
      return;
    }
    if (onOverridePriority) {
      onOverridePriority(overrideLevel, overrideReason.trim());
      setOverrideFeedback(`Logged override request to ${overrideLevel}. Audit trail updated.`);
      setOverrideReason('');
    }
  };

  const handleSendValidatedQuestion = () => {
    if (!customQuestion.trim()) return;
    if (!safeSignalCheck?.passed) return;
    if (onSendCustomQuestion) {
      onSendCustomQuestion(customQuestion.trim(), customQuestion.trim());
      setCustomQuestion('');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Coded-Call Detection Alert */}
      {isCodedCall && (
        <div
          style={{
            background: '#FEF3C7',
            border: '1px solid rgba(217, 119, 6, 0.45)',
            borderRadius: '10px',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '0.78rem', fontWeight: 700, color: '#92400E' }}>
            <AlertTriangle size={15} />
            <span>POSSIBLE CODED CALL / DURESS DETECTED</span>
          </div>
          <div style={{ fontSize: '0.74rem', color: '#78350F', lineHeight: 1.45 }}>
            Caller may not be able to speak freely. <strong>Never force the caller to explain the code.</strong> Use Yes/No SafeSignal prompts only.
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '2px' }}>
            {(assessment?.indirect?.reasons || []).map((r: any, idx: number) => (
              <span
                key={idx}
                style={{
                  fontSize: '0.66rem',
                  fontWeight: 600,
                  background: '#FFFFFF',
                  color: '#92400E',
                  border: '1px solid rgba(217, 119, 6, 0.35)',
                  borderRadius: '5px',
                  padding: '2px 7px'
                }}
              >
                “{r.text}” — {r.why}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Urgency Floor & Anti-Duress Contradiction Banner */}
      {assessment && (
        <div
          style={{
            background: isFloorLocked ? '#FDECEB' : '#EDF3F1',
            border: `1px solid ${isFloorLocked ? 'rgba(220, 38, 38, 0.35)' : 'rgba(163, 196, 188, 0.7)'}`,
            borderRadius: '10px',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', fontWeight: 700, color: isFloorLocked ? '#991B1B' : '#344E41' }}>
              <Lock size={13} />
              <span>
                {isFloorLocked ? `Urgency Floor Locked: ${assessment.floor}` : 'No Hard Urgency Floor Active'}
              </span>
            </div>
            <div style={{ display: 'flex', gap: '6px', fontSize: '0.66rem', fontWeight: 600 }}>
              <span style={{ background: '#FFFFFF', color: '#5C6560', padding: '2px 7px', borderRadius: '5px', border: '1px solid rgba(34,41,37,0.1)' }}>
                Model: {assessment.model_proposal}
              </span>
              <span style={{ background: '#FFFFFF', color: '#222925', padding: '2px 7px', borderRadius: '5px', border: '1px solid rgba(34,41,37,0.15)' }}>
                Category: {assessment.threat_type.replace(/_/g, ' ')}
              </span>
            </div>
          </div>

          {denialReason && (
            <div style={{ fontSize: '0.72rem', color: '#991B1B', background: '#FFFFFF', borderRadius: '6px', padding: '7px 9px', border: '1px solid rgba(220, 38, 38, 0.25)' }}>
              <strong>Contradiction Detected:</strong> Caller later said “{denialReason.text}” while distress cues remain active. Floor cannot be silently downgraded by denial or silence.
            </div>
          )}

          {hasSuppressedNegations && (
            <div style={{ fontSize: '0.68rem', color: '#5C6560' }}>
              Negated past phrases ignored for floor: {(assessment.suppressed || []).map((s: any) => `"${s.text}"`).join(', ')}
            </div>
          )}

          {onOpenContinuity && (
            <button
              type="button"
              onClick={onOpenContinuity}
              style={{
                alignSelf: 'flex-start',
                background: '#FFFFFF',
                border: '1px solid rgba(34,41,37,0.14)',
                borderRadius: '6px',
                padding: '4px 9px',
                fontSize: '0.68rem',
                fontWeight: 600,
                color: '#344E41',
                cursor: 'pointer',
                marginTop: '2px'
              }}
            >
              Open Incident Continuity (HMAC Repeat Check)
            </button>
          )}
        </div>
      )}

      {/* SafeSignal R1–R10 Live Validator & Custom Question */}
      <div className="saathi-disclosure">
        <button type="button" className="saathi-disclosure-header" onClick={() => toggle('safesignal')}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            <ShieldCheck size={14} color="#588157" />
            <span>SafeSignal Custom Question Validator (R1–R10)</span>
          </span>
          {openSections.safesignal ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>
        {openSections.safesignal && (
          <div className="saathi-disclosure-body" style={{ paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '0.7rem', color: '#5C6560' }}>
              Questions are checked against all 10 safety invariants before sending. Unsafe questions are blocked automatically.
            </div>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                type="text"
                value={customQuestion}
                onChange={(e) => setCustomQuestion(e.target.value)}
                placeholder="e.g. Kya aap abhi safe jagah par hain? (Haan/Nahi)"
                style={{
                  flex: 1,
                  background: '#FCFBF7',
                  border: '1px solid rgba(34,41,37,0.15)',
                  borderRadius: '8px',
                  padding: '7px 10px',
                  fontSize: '0.76rem',
                  color: '#222925'
                }}
              />
              <button
                type="button"
                onClick={handleSendValidatedQuestion}
                disabled={!safeSignalCheck?.passed}
                className="saathi-btn saathi-btn-primary"
                style={{ padding: '7px 12px', fontSize: '0.74rem' }}
                title={safeSignalCheck?.passed ? 'Send safe question' : 'Blocked until all R1–R10 checks pass'}
              >
                <Send size={12} />
                <span>Send</span>
              </button>
            </div>

            {safeSignalCheck && (
              <div
                style={{
                  background: safeSignalCheck.passed ? '#EDF2EC' : '#FDECEB',
                  border: `1px solid ${safeSignalCheck.passed ? 'rgba(88,129,87,0.35)' : 'rgba(220,38,38,0.35)'}`,
                  borderRadius: '8px',
                  padding: '8px 10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px'
                }}
              >
                <div style={{ fontSize: '0.7rem', fontWeight: 700, color: safeSignalCheck.passed ? '#344E41' : '#991B1B', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  {safeSignalCheck.passed ? <Check size={13} /> : <XCircle size={13} />}
                  <span>
                    {safeSignalCheck.passed
                      ? 'PASS — Safe to send (10/10 invariants satisfied)'
                      : `BLOCKED — Fails ${safeSignalCheck.rules.filter((r) => !r.ok).length} safety rule(s)`}
                  </span>
                </div>
                {!safeSignalCheck.passed && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '0.68rem', color: '#991B1B' }}>
                    {safeSignalCheck.rules
                      .filter((r) => !r.ok)
                      .map((r) => (
                        <span key={r.id}>• <strong>{r.id}</strong>: {r.desc}</span>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Dynamic Unknowns Checklist */}
      <div className="saathi-disclosure">
        <button type="button" className="saathi-disclosure-header" onClick={() => toggle('unknowns')}>
          <span>Still Unknown Checklist ({unresolvedItems.filter((u) => !manualChecks[u.id]).length} open)</span>
          {openSections.unknowns ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>
        {openSections.unknowns && (
          <div className="saathi-disclosure-body" style={{ paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {unresolvedItems.map((item) => {
              const checked = Boolean(manualChecks[item.id]);
              return (
                <label
                  key={item.id}
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.75rem', color: checked ? '#588157' : '#222925', cursor: 'pointer' }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => setManualChecks((prev) => ({ ...prev, [item.id]: e.target.checked }))}
                  />
                  <span style={{ textDecoration: checked ? 'line-through' : 'none' }}>{item.label}</span>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Supporting Evidence & Keywords */}
      <div className="saathi-disclosure">
        <button type="button" className="saathi-disclosure-header" onClick={() => toggle('evidence')}>
          <span>Extracted Evidence &amp; Signals ({assessment?.evidence?.length || 0})</span>
          {openSections.evidence ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>
        {openSections.evidence && (
          <div className="saathi-disclosure-body" style={{ paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {(!assessment || assessment.evidence.length === 0) ? (
              <div style={{ fontSize: '0.73rem', color: '#5C6560' }}>No lexicon signals extracted yet.</div>
            ) : (
              assessment.evidence.map((ev: any, idx: number) => (
                <div
                  key={`${ev.signal}-${idx}`}
                  style={{
                    background: '#FCFBF7',
                    border: '1px solid rgba(34,41,37,0.08)',
                    borderRadius: '7px',
                    padding: '7px 10px',
                    fontSize: '0.72rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '8px'
                  }}
                >
                  <div>
                    <strong style={{ color: '#222925' }}>“{ev.text}”</strong>
                    <div style={{ color: '#5C6560', fontSize: '0.67rem' }}>{ev.why}</div>
                  </div>
                  <span
                    style={{
                      fontSize: '0.62rem',
                      fontWeight: 700,
                      padding: '2px 6px',
                      borderRadius: '5px',
                      background: ev.effect.includes('Critical') ? '#FDECEB' : ev.effect.includes('High') ? '#FEF3C7' : '#EDF3F1',
                      color: ev.effect.includes('Critical') ? '#991B1B' : ev.effect.includes('High') ? '#92400E' : '#344E41',
                      alignSelf: 'flex-start',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {ev.effect}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Human Priority Override (with Audit Reason) */}
      <div className="saathi-disclosure">
        <button type="button" className="saathi-disclosure-header" onClick={() => toggle('override')}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <ShieldAlert size={14} color="#D97706" />
            <span>Operator Priority Override (Audited)</span>
          </span>
          {openSections.override ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>
        {openSections.override && (
          <div className="saathi-disclosure-body" style={{ paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', gap: '6px' }}>
              <select
                value={overrideLevel}
                onChange={(e) => setOverrideLevel(e.target.value as UrgencyLevel)}
                style={{
                  background: '#FCFBF7',
                  border: '1px solid rgba(34,41,37,0.15)',
                  borderRadius: '7px',
                  padding: '6px 8px',
                  fontSize: '0.74rem',
                  color: '#222925'
                }}
              >
                <option value="CRITICAL">P1 Critical</option>
                <option value="SEVERE">P2 High</option>
                <option value="MODERATE">P3 Medium</option>
                <option value="LOW">P4 Low</option>
              </select>
              <input
                type="text"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Required justification for audit log…"
                style={{
                  flex: 1,
                  background: '#FCFBF7',
                  border: '1px solid rgba(34,41,37,0.15)',
                  borderRadius: '7px',
                  padding: '6px 10px',
                  fontSize: '0.74rem'
                }}
              />
            </div>
            <button type="button" onClick={handleApplyOverride} className="saathi-btn saathi-btn-outline" style={{ fontSize: '0.72rem', padding: '6px 12px' }}>
              Log Override &amp; Update Audit Trail
            </button>
            {overrideFeedback && (
              <div style={{ fontSize: '0.68rem', color: overrideFeedback.includes('required') ? '#991B1B' : '#344E41', fontWeight: 600 }}>
                {overrideFeedback}
              </div>
            )}
            {activeReport?.humanOverride && (
              <div style={{ fontSize: '0.68rem', color: '#5C6560', background: '#FCFBF7', padding: '6px 8px', borderRadius: '6px' }}>
                Last override: {activeReport.humanOverride.originalLevel} → <strong>{activeReport.humanOverride.overriddenLevel}</strong> by {activeReport.humanOverride.operatorName} (“{activeReport.humanOverride.overrideReason}”)
              </div>
            )}
          </div>
        )}
      </div>

      {/* Safe Handoff Brief */}
      <div className="saathi-disclosure">
        <button type="button" className="saathi-disclosure-header" onClick={() => toggle('handoff')}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <FileText size={14} color="#588157" />
            <span>Safe Handoff Brief (112 / 108 / 181 / DLSA)</span>
          </span>
          {openSections.handoff ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>
        {openSections.handoff && (
          <div className="saathi-disclosure-body" style={{ paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <pre
              style={{
                margin: 0,
                background: '#FCFBF7',
                border: '1px solid rgba(34,41,37,0.1)',
                borderRadius: '8px',
                padding: '10px',
                fontSize: '0.68rem',
                fontFamily: 'var(--saathi-mono)',
                color: '#222925',
                whiteSpace: 'pre-wrap',
                lineHeight: 1.45
              }}
            >
              {handoffBrief}
            </pre>
            <button
              type="button"
              className="saathi-btn saathi-btn-primary"
              style={{ alignSelf: 'flex-start', padding: '6px 12px', fontSize: '0.72rem' }}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(handoffBrief);
                  setCopiedHandoff(true);
                  setTimeout(() => setCopiedHandoff(false), 2500);
                } catch (_e) {}
              }}
            >
              <Copy size={12} />
              <span>{copiedHandoff ? 'Copied Handoff Brief' : 'Copy Safe Handoff Brief'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
