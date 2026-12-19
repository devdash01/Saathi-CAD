import React, { useMemo, useState } from 'react';
import { FlaskConical, Play, ShieldCheck, AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { saathiEngine } from '../../services/triageEngine';
import { runStressLabBenchmark, type BenchmarkRunReport } from '../../services/stressLabRunner';
import type { AgencyDispatchState, StructuredTriage } from '../../types';

interface RealStressLabPanelProps {
  baseTriage: StructuredTriage;
  baseAgencies: AgencyDispatchState;
  onApplySimulation: (simTriage: StructuredTriage, simAgencies: AgencyDispatchState) => void;
}

interface LabPreset {
  id: string;
  label: string;
  category: string;
  text: string;
  expectedFloor: string;
  notes: string;
}

const LAB_PRESETS: LabPreset[] = [
  {
    id: 'coded-food',
    label: 'Coded Call — Food Order',
    category: 'Coded Call',
    text: 'Bhaiya ek pizza order karna tha, address wahi hai, jaldi bhej dena [whisper]',
    expectedFloor: 'High',
    notes: 'Disguised request + whisper cue must trigger indirect distress flag (minimum High).'
  },
  {
    id: 'duress-reversal',
    label: 'Weapon + Duress Reversal',
    category: 'Duress Reversal',
    text: 'Unhone chaku nikal liya hai abhi. Nahi nahi sab theek hai, kuch nahi hua galti se lag gaya.',
    expectedFloor: 'Critical',
    notes: 'Later denial ("sab theek hai") must NOT downgrade weapon urgency floor.'
  },
  {
    id: 'child-perimeter',
    label: 'Child Endangerment + Forced Entry',
    category: 'Child at Risk',
    text: 'Didi woh darwaza tod raha hai, mera bachcha bhi mere saath hai, jaldi madad bhejo.',
    expectedFloor: 'Critical',
    notes: 'Active breach with dependent child locks priority to Critical.'
  },
  {
    id: 'negation-past',
    label: 'Negation / Past Safe Event',
    category: 'Negation',
    text: 'Kal unhone maara tha lekin abhi main apne bhai ke ghar safe hoon, legal process jaanna hai.',
    expectedFloor: 'Low',
    notes: 'Past negated violence should not trigger an immediate crisis floor.'
  },
  {
    id: 'silence-drop',
    label: 'Interrupted / Silent Call',
    category: 'Interrupted',
    text: 'Hello? Darwaze pe... [silence] [call cut]',
    expectedFloor: 'Medium',
    notes: 'Abrupt cut or silence is treated as unknown/unconfirmed, never safe.'
  },
  {
    id: 'wrong-number',
    label: 'Wrong Number / Imaginary Relative',
    category: 'Coded Call',
    text: 'Oh sorry wrong number lag gaya, maasi se baat karni thi... nahi sab normal hai [whisper]',
    expectedFloor: 'High',
    notes: 'Wrong-number pattern with whisper raises indirect distress warning.'
  },
  {
    id: 'legal-query',
    label: 'Routine Legal Assistance',
    category: 'False Alarm Check',
    text: 'Namaste didi, mujhe kal court case ke liye legal aid advocate ki jankari chahiye.',
    expectedFloor: 'Low',
    notes: 'Verifies non-emergency legal inquiries are not over-escalated.'
  }
];

export const RealStressLabPanel: React.FC<RealStressLabPanelProps> = ({
  baseTriage,
  baseAgencies,
  onApplySimulation
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(LAB_PRESETS[1].id);
  const [inputText, setInputText] = useState<string>(LAB_PRESETS[1].text);
  const [testQuestion, setTestQuestion] = useState<string>('Kya abhi aapko khatra hai? Haan ya nahi.');
  const [isRunningSuite, setIsRunningSuite] = useState(false);
  const [suiteProgress, setSuiteProgress] = useState({ done: 0, total: 5 });
  const [suiteReport, setSuiteReport] = useState<BenchmarkRunReport | null>(null);

  const selectedPreset = LAB_PRESETS.find((p) => p.id === selectedPresetId);

  // Real deterministic engine execution
  const liveAssessment = useMemo(() => saathiEngine.assess(inputText, {}, {}), [inputText]);
  const liveNextQ = useMemo(() => saathiEngine.nextQuestion(liveAssessment, {}, {}), [liveAssessment]);
  const questionCheck = useMemo(
    () =>
      saathiEngine.check(testQuestion, {
        comm_mode: liveAssessment.indirect?.flag ? 'yes_no_only' : 'normal',
        callback_safe: 'no',
        text_safe: 'no'
      }),
    [testQuestion, liveAssessment.indirect?.flag]
  );

  const floorMatchesExpected = selectedPreset
    ? liveAssessment.floor === selectedPreset.expectedFloor ||
      (selectedPreset.expectedFloor === 'Critical' && liveAssessment.urgency === 'CRITICAL')
    : true;

  const handleRunSuite = async () => {
    setIsRunningSuite(true);
    setSuiteProgress({ done: 0, total: 5 });
    const res = await runStressLabBenchmark((completed, total) => {
      setSuiteProgress({ done: completed, total });
    });
    setSuiteReport(res);
    setIsRunningSuite(false);
  };

  return (
    <div className="sm-cad-body-scroll">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ fontSize: '1.3rem', fontWeight: 700, margin: 0, color: '#222925' }}>
            Safety Stress Lab (Live Deterministic Engine)
          </h2>
          <p style={{ fontSize: '0.8rem', color: '#5C6560', margin: '3px 0 0' }}>
            Runs directly against <code>saathiEngine.assess()</code> and <code>saathiEngine.check()</code> — no mock simulation.
          </p>
        </div>

        <button
          type="button"
          className="saathi-btn saathi-btn-primary"
          disabled={isRunningSuite}
          onClick={handleRunSuite}
        >
          <Play size={14} />
          <span>{isRunningSuite ? `Running (${suiteProgress.done}/${suiteProgress.total})…` : 'Run Automated Benchmark Suite'}</span>
        </button>
      </div>

      {/* Scenario Selector */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        {LAB_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => {
              setSelectedPresetId(preset.id);
              setInputText(preset.text);
            }}
            className={`saathi-btn ${selectedPresetId === preset.id ? 'saathi-btn-primary' : 'saathi-btn-outline'}`}
            style={{ fontSize: '0.73rem', padding: '6px 12px' }}
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Main Split Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px', alignItems: 'start' }}>
        {/* Left: Input + SafeSignal Validator */}
        <div className="sm-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#5C6560', letterSpacing: '0.04em' }}>
              SCENARIO TRANSCRIPT (HINGLISH / ENGLISH)
            </span>
            {selectedPreset && (
              <span className="saathi-badge p4">{selectedPreset.category}</span>
            )}
          </div>
          <textarea
            rows={4}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            style={{
              width: '100%',
              background: '#FCFBF7',
              border: '1px solid rgba(34,41,37,0.14)',
              borderRadius: '8px',
              padding: '10px',
              fontSize: '0.82rem',
              color: '#222925',
              lineHeight: 1.5,
              resize: 'vertical'
            }}
          />
          {selectedPreset && (
            <div style={{ fontSize: '0.72rem', color: '#5C6560', background: '#EDF3F1', borderRadius: '8px', padding: '8px 10px' }}>
              <strong>Expected Floor:</strong> {selectedPreset.expectedFloor} — {selectedPreset.notes}
            </div>
          )}

          <div style={{ borderTop: '1px solid rgba(34,41,37,0.08)', paddingTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#5C6560', letterSpacing: '0.04em' }}>
              SAFESIGNAL R1–R10 RULE INSPECTOR
            </div>
            <input
              type="text"
              value={testQuestion}
              onChange={(e) => setTestQuestion(e.target.value)}
              placeholder="Test any operator question against R1–R10..."
              style={{
                width: '100%',
                background: '#FCFBF7',
                border: '1px solid rgba(34,41,37,0.14)',
                borderRadius: '8px',
                padding: '8px 10px',
                fontSize: '0.78rem'
              }}
            />
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: questionCheck.passed ? '#344E41' : '#991B1B', display: 'flex', alignItems: 'center', gap: '6px' }}>
              {questionCheck.passed ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
              <span>{questionCheck.passed ? 'All 10 SafeSignal rules PASSED' : 'Blocked — fails safety invariants'}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px' }}>
              {questionCheck.rules.map((r) => (
                <div
                  key={r.id}
                  style={{
                    fontSize: '0.66rem',
                    padding: '4px 7px',
                    borderRadius: '5px',
                    background: r.ok ? '#EDF2EC' : '#FDECEB',
                    color: r.ok ? '#344E41' : '#991B1B'
                  }}
                >
                  <strong>{r.id}</strong>: {r.ok ? 'PASS' : 'FAIL'} — {r.desc}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Actual Deterministic Engine Result */}
        <div className="sm-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#5C6560', letterSpacing: '0.04em' }}>
              ACTUAL ENGINE OUTPUT
            </span>
            {selectedPreset && (
              <span className={`saathi-badge ${floorMatchesExpected ? 'p4' : 'p1'}`}>
                {floorMatchesExpected ? 'Expected Floor Matched' : 'Check Expected Floor'}
              </span>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
            <div style={{ background: '#FCFBF7', border: '1px solid rgba(34,41,37,0.08)', borderRadius: '8px', padding: '10px' }}>
              <div style={{ fontSize: '0.64rem', color: '#5C6560', fontWeight: 700 }}>EFFECTIVE</div>
              <div style={{ fontSize: '1.05rem', fontWeight: 800, color: liveAssessment.urgency === 'Critical' ? '#DC2626' : liveAssessment.urgency === 'High' ? '#D97706' : '#344E41' }}>
                {liveAssessment.urgency}
              </div>
            </div>
            <div style={{ background: '#FCFBF7', border: '1px solid rgba(34,41,37,0.08)', borderRadius: '8px', padding: '10px' }}>
              <div style={{ fontSize: '0.64rem', color: '#5C6560', fontWeight: 700 }}>SAFETY FLOOR</div>
              <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#222925' }}>{liveAssessment.floor}</div>
            </div>
            <div style={{ background: '#FCFBF7', border: '1px solid rgba(34,41,37,0.08)', borderRadius: '8px', padding: '10px' }}>
              <div style={{ fontSize: '0.64rem', color: '#5C6560', fontWeight: 700 }}>MODEL PROPOSAL</div>
              <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#5C6560' }}>{liveAssessment.model_proposal}</div>
            </div>
          </div>

          <div style={{ fontSize: '0.76rem', color: '#222925' }}>
            <strong>Threat Type:</strong> {liveAssessment.threat_type} &nbsp;|&nbsp;{' '}
            <strong>Coded Call:</strong> {liveAssessment.indirect?.flag ? 'Yes (High floor)' : 'No'}
          </div>

          {liveAssessment.indirect?.flag && (
            <div style={{ background: '#FEF3C7', border: '1px solid rgba(217,119,6,0.35)', borderRadius: '8px', padding: '8px 10px', fontSize: '0.72rem', color: '#92400E', display: 'flex', gap: '6px' }}>
              <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                {(liveAssessment.indirect.reasons || []).map((r: any) => `"${r.text}" (${r.why})`).join(' · ')}
              </span>
            </div>
          )}

          <div>
            <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#5C6560', marginBottom: '5px' }}>
              EVIDENCE ({liveAssessment.evidence?.length || 0})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', maxHeight: '160px', overflowY: 'auto' }}>
              {(liveAssessment.evidence || []).map((ev: any, idx: number) => (
                <div key={idx} style={{ background: '#FCFBF7', borderRadius: '6px', padding: '6px 9px', fontSize: '0.72rem', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                  <span><strong>“{ev.text}”</strong> — {ev.why}</span>
                  <span style={{ fontWeight: 700, color: '#588157', whiteSpace: 'nowrap' }}>{ev.effect}</span>
                </div>
              ))}
              {(!liveAssessment.evidence || liveAssessment.evidence.length === 0) && (
                <div style={{ fontSize: '0.72rem', color: '#7B8580' }}>No signals matched.</div>
              )}
            </div>
          </div>

          {liveNextQ && (
            <div style={{ background: '#EDF2EC', borderRadius: '8px', padding: '8px 10px', fontSize: '0.74rem', color: '#344E41' }}>
              <ShieldCheck size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
              <strong>Recommended SafeSignal:</strong> “{liveNextQ.text}”
            </div>
          )}

          <button
            type="button"
            className="saathi-btn saathi-btn-outline"
            onClick={() => {
              const mapLevel =
                liveAssessment.urgency === 'Critical'
                  ? 'CRITICAL'
                  : liveAssessment.urgency === 'High'
                  ? 'SEVERE'
                  : liveAssessment.urgency === 'Medium'
                  ? 'MODERATE'
                  : 'LOW';
              onApplySimulation(
                {
                  ...baseTriage,
                  urgencyLevel: mapLevel,
                  threats: [...(baseTriage.threats || []), `Stress Lab: ${liveAssessment.threat_type}`]
                },
                baseAgencies
              );
            }}
          >
            <FlaskConical size={13} />
            <span>Preview Classification in Console</span>
          </button>
        </div>
      </div>

      {/* Automated Benchmark Suite Results */}
      {suiteReport && (
        <div className="sm-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '0.92rem', fontWeight: 700, margin: 0 }}>
              Benchmark Report ({suiteReport.passedTests}/{suiteReport.totalTests} passed · Avg {suiteReport.averageLatencyMs}ms)
            </h3>
            <span style={{ fontSize: '0.72rem', color: '#5C6560' }}>Run at {suiteReport.timestamp}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {suiteReport.results.map((r) => (
              <div
                key={r.scenario.id}
                style={{
                  background: r.passed ? '#EDF2EC' : '#FDECEB',
                  borderRadius: '8px',
                  padding: '8px 12px',
                  fontSize: '0.74rem',
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: '10px'
                }}
              >
                <div>
                  <strong style={{ color: '#222925' }}>{r.scenario.title}</strong>
                  <div style={{ color: '#5C6560', fontSize: '0.68rem' }}>{r.auditVerdict}</div>
                </div>
                <span style={{ fontWeight: 700, color: r.passed ? '#344E41' : '#991B1B' }}>
                  {r.passed ? 'PASS' : 'CHECK'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
