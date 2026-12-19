import React, { useState, useEffect, useRef } from 'react';
import {
  MapPin,
  Radio,
  Zap,
  Check,
  Users,
  BarChart3,
  Settings,
  Headphones,
  Bell,
  ChevronRight,
  ChevronDown,
  Phone,
  MessageSquare,
  Send,
  Shield,
  Activity,
  FlaskConical,
  Maximize2,
  Home,
  AlertCircle
} from 'lucide-react';
import { TacticalEmergencyMap } from './TacticalEmergencyMap';
import { SaathiShieldLogo } from './SaathiShieldLogo';
import { TriageSafetyInsights } from './operator/TriageSafetyInsights';
import { RealStressLabPanel } from './stress-lab/RealStressLabPanel';
import { ShiftWallboardPanel } from './wallboard/ShiftWallboardPanel';
import { IncidentContinuityModal } from './IncidentContinuityModal';
import { emergencyContactService } from '../services/emergencyContactService';
import { HighlightedEmergencyText } from '../services/emergencyKeywordService';
import type { SyncStatus } from '../services/cloudSyncService';
import type {
  StructuredTriage,
  SafetyFloor,
  AgencyDispatchState,
  SafeSignalQuestion,
  UrgencyLevel,
  EvidenceItem,
  EmergencyContact
} from '../types';
import type { EmergencyServiceEntity } from '../services/locationService';
import type { EmergencyReport, OperatorSession } from '../types/report';

export type OperatorCadTab =
  | 'console'
  | 'incidents'
  | 'livemap'
  | 'resources'
  | 'wallboard'
  | 'stresslab'
  | 'settings';

interface OperatorCadProps {
  inputText: string;
  translatedText: string;
  extractedLocation: string;
  isExtractedFromSpeech: boolean;
  callerCoords: [number, number];
  nearbyServices: EmergencyServiceEntity[];
  audioUrl?: string;
  triage: StructuredTriage;
  safetyFloor: SafetyFloor;
  agencies: AgencyDispatchState;
  questions: SafeSignalQuestion[];
  onDispatchAgency: (key: keyof AgencyDispatchState) => void;
  onApproveQuestion: (id: string) => void;
  onSendToCaller: (id: string) => void;
  onApplySimulation: (simTriage: StructuredTriage, simAgencies: AgencyDispatchState) => void;
  sarvamStatus: 'connected' | 'transcribing' | 'idle' | 'error';
  sarvamLatency?: number;
  isLiveLocationSharing?: boolean;
  activeReport?: EmergencyReport;
  allReports?: EmergencyReport[];
  onSelectReport?: (repId: string) => void;
  onAcknowledgeReport?: () => void;
  onOverridePriority?: (newLevel: UrgencyLevel, reason: string) => void;
  onCallerAnswer?: (questionId: string, answer: string) => void;
  onSendCustomQuestion?: (hinglish: string, english?: string) => void;
  onAppendInput?: (newStatement: string) => void;
  operatorSession: OperatorSession;
  aiConfidence?: { score: number; isUncertain: boolean; rationale: string };
  onUpdateLocation?: (loc: string) => void;
  syncStatus?: SyncStatus;
  isOnline?: boolean;
  syncChannel?: string;
  onChangeSyncChannel?: (channel: string) => void;
}

function getTimeGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning,';
  if (hr < 17) return 'Good afternoon,';
  return 'Good evening,';
}

export const OperatorCadView: React.FC<OperatorCadProps> = ({
  inputText,
  translatedText: _translatedText,
  extractedLocation,
  isExtractedFromSpeech,
  callerCoords,
  nearbyServices,
  audioUrl: _audioUrl,
  triage,
  safetyFloor,
  agencies,
  questions,
  onDispatchAgency,
  onApproveQuestion,
  onSendToCaller,
  onSendCustomQuestion,
  onApplySimulation,
  isLiveLocationSharing,
  activeReport,
  allReports = [],
  onSelectReport,
  onAcknowledgeReport,
  onOverridePriority,
  onCallerAnswer,
  onAppendInput,
  operatorSession,
  aiConfidence: _aiConfidence,
  onUpdateLocation,
  sarvamStatus,
  syncStatus = 'connected',
  isOnline = true,
  syncChannel = 'saathi-live-1187',
  onChangeSyncChannel
}) => {
  const [activeTab, setActiveTab] = useState<OperatorCadTab>('console');
  const [isEditingChannel, setIsEditingChannel] = useState(false);
  const [channelDraft, setChannelDraft] = useState(syncChannel);
  const [showOperatorMenu, setShowOperatorMenu] = useState(false);
  const [showNotifMenu, setShowNotifMenu] = useState(false);
  const [isContinuityModalOpen, setIsContinuityModalOpen] = useState(false);
  const [showExpandedTriage, setShowExpandedTriage] = useState(false);
  const [showTranscriptNoteInput, setShowTranscriptNoteInput] = useState(false);

  const rawCallerText = (inputText || activeReport?.callerText || '').trim();
  const hasInput = Boolean(
    rawCallerText.length > 0 ||
    (triage?.threats && triage.threats.length > 0) ||
    (triage?.evidenceLinks && triage.evidenceLinks.length > 0) ||
    (activeReport && activeReport.urgencyLevel && activeReport.urgencyLevel !== 'LOW')
  );

  // Live Call Duration
  const [callDuration, setCallDuration] = useState(0);
  const [isCallEnded, setIsCallEnded] = useState(false);
  const [isEscalatedToP1, setIsEscalatedToP1] = useState(false);

  const prevCallerTextRef = useRef<string>('');
  useEffect(() => {
    if (rawCallerText && !prevCallerTextRef.current) {
      setCallDuration(1);
      setIsCallEnded(false);
      setIsEscalatedToP1(false);
    }
    prevCallerTextRef.current = rawCallerText;
  }, [rawCallerText]);

  useEffect(() => {
    if (isCallEnded || !hasInput) return;
    const interval = setInterval(() => setCallDuration((prev) => prev + 1), 1000);
    return () => clearInterval(interval);
  }, [isCallEnded, hasInput]);

  const formatDuration = (secs: number) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  // Manual notes & SafeSignal states
  const [manualNote, setManualNote] = useState('');
  const [notesList, setNotesList] = useState<string[]>([]);
  const [selectedAnswer, setSelectedAnswer] = useState<'Haan' | 'Nahi' | 'NoAnswer' | null>(null);
  const [isCustomQuestionSent, setIsCustomQuestionSent] = useState(false);

  // Incidents filter states
  const [incidentFilter, setIncidentFilter] = useState<'open' | 'closed'>('open');
  const [incidentPriorityFilter, setIncidentPriorityFilter] = useState<'all' | 'CRITICAL' | 'SEVERE'>('all');
  const [incidentSearchQuery, setIncidentSearchQuery] = useState('');
  const [docketActionToast, setDocketActionToast] = useState<string | null>(null);
  const [eventLogFilter, setEventLogFilter] = useState<'all' | 'caller' | 'operator' | 'system' | 'units'>('all');

  // Emergency Contacts
  const [emergencyContacts, setEmergencyContacts] = useState<EmergencyContact[]>(() =>
    emergencyContactService.getContacts()
  );
  useEffect(() => {
    const unsub = emergencyContactService.subscribe((list) => setEmergencyContacts(list));
    return unsub;
  }, []);

  const handleAddManualNote = () => {
    if (!manualNote.trim()) return;
    const note = manualNote.trim();
    setNotesList((prev) => [...prev, note]);
    setManualNote('');
    if (onAppendInput) onAppendInput(note);
  };

  const handleSafeSignalSelect = (ans: 'Haan' | 'Nahi' | 'NoAnswer') => {
    setSelectedAnswer(ans);
    if (ans === 'Haan') {
      setIsEscalatedToP1(true);
    }
    if (questions && questions[0] && onCallerAnswer) {
      onCallerAnswer(questions[0].id, ans === 'Haan' ? 'YES' : ans === 'Nahi' ? 'NO' : 'SILENCE');
    }
  };

  const handleEscalateToP1 = () => {
    setIsEscalatedToP1(true);
    if (onOverridePriority) {
      onOverridePriority('CRITICAL', 'Manual Operator Escalation to P1');
    }
    onDispatchAgency('police');
  };

  const effectiveUrgency: UrgencyLevel = isEscalatedToP1
    ? 'CRITICAL'
    : (triage?.urgencyLevel || 'LOW');

  const urgencyBadgeLabel = !hasInput
    ? 'STANDBY'
    : effectiveUrgency === 'CRITICAL'
    ? 'P1'
    : effectiveUrgency === 'SEVERE'
    ? 'P2'
    : effectiveUrgency === 'MODERATE'
    ? 'P3'
    : 'P4';

  const weaponEv = (triage?.evidenceLinks || []).find((e: EvidenceItem) =>
    e.category === 'threat' &&
    ['chaku', 'hathiyar', 'weapon', 'knife', 'bandook', 'gun'].some((w) =>
      e.quoteHinglish.toLowerCase().includes(w)
    )
  );
  const injuryEv = (triage?.evidenceLinks || []).find((e: EvidenceItem) => e.category === 'injury');

  const reportCode = activeReport?.id
    ? (activeReport.id.startsWith('SA-') ? `INC-${activeReport.id.slice(-4)}` : activeReport.id)
    : 'INC-1187';

  const alertTime = activeReport?.createdAt
    ? new Date(activeReport.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '15:52';

  const isPoliceDispatched = agencies?.police?.status === 'DISPATCHED';
  const isLocationLocked = Boolean(extractedLocation);

  const primaryNavItems: Array<{ id: OperatorCadTab; label: string; icon: React.ReactNode }> = [
    { id: 'console', label: 'Dashboard', icon: <Home size={15} strokeWidth={1.9} /> },
    { id: 'incidents', label: 'Incidents', icon: <Zap size={15} strokeWidth={1.9} /> },
    { id: 'livemap', label: 'Live Map', icon: <MapPin size={15} strokeWidth={1.9} /> },
    { id: 'resources', label: 'Resources', icon: <Users size={15} strokeWidth={1.9} /> },
    { id: 'wallboard', label: 'Reports', icon: <BarChart3 size={15} strokeWidth={1.9} /> },
    { id: 'settings', label: 'Settings', icon: <Settings size={15} strokeWidth={1.9} /> }
  ];

  // Filtered audit events
  const filteredAudit = (activeReport?.auditTrail || []).filter((item) => {
    if (eventLogFilter === 'all') return true;
    if (eventLogFilter === 'units') return item.action.includes('DISPATCH');
    return item.actor === eventLogFilter;
  });

  // Fallback resources list matching reference visual if geolocation hasn't populated yet
  const displayResources = nearbyServices.length > 0
    ? nearbyServices.slice(0, 4)
    : [
        {
          id: 'def-pcr',
          type: 'police' as const,
          name: 'PCR 14 · Paschim Vihar',
          categoryLabel: '112 Police',
          address: 'Paschim Vihar, New Delhi',
          distanceKm: 0.9,
          etaMins: 3,
          lat: callerCoords[0] + 0.005,
          lon: callerCoords[1] - 0.004,
          contactNumber: '112',
          status: 'available' as const
        },
        {
          id: 'def-osc',
          type: 'shelter' as const,
          name: 'One Stop Centre',
          categoryLabel: '181 Sakhi OSC',
          address: 'Hari Nagar, New Delhi',
          distanceKm: 2.4,
          etaMins: 9,
          lat: callerCoords[0] - 0.006,
          lon: callerCoords[1] + 0.005,
          contactNumber: '181',
          status: 'available' as const
        },
        {
          id: 'def-amb',
          type: 'hospital' as const,
          name: 'Ambulance · Trauma Unit',
          categoryLabel: '108 Medical',
          address: 'Mangolpuri, New Delhi',
          distanceKm: 1.9,
          etaMins: 7,
          lat: callerCoords[0] + 0.004,
          lon: callerCoords[1] + 0.006,
          contactNumber: '108',
          status: 'available' as const
        }
      ];

  const handleResourceClick = (type: EmergencyServiceEntity['type']) => {
    if (type === 'police') onDispatchAgency('police');
    else if (type === 'hospital') onDispatchAgency('medical');
    else if (type === 'shelter') onDispatchAgency('shelter');
    else onDispatchAgency('legalAid');
  };

  return (
    <div className="sm-cad-shell">
      {/* ======================================================== */}
      {/* LEFT SAGE SIDEBAR                                        */}
      {/* ======================================================== */}
      <aside className="sm-cad-sidebar">
        <div>
          <div className="sm-cad-brand">
            <SaathiShieldLogo size={32} />
            <span className="sm-cad-brand-name">SAATHI</span>
          </div>

          <nav className="sm-cad-nav-list">
            {primaryNavItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`sm-cad-nav-item ${activeTab === item.id ? 'active' : ''}`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}

            <div className="sm-cad-nav-secondary">
              <button
                type="button"
                onClick={() => setActiveTab('stresslab')}
                className={`sm-cad-nav-item ${activeTab === 'stresslab' ? 'active' : ''}`}
                style={{ fontSize: '0.73rem', opacity: activeTab === 'stresslab' ? 1 : 0.78 }}
              >
                <FlaskConical size={14} strokeWidth={1.8} />
                <span>Stress Lab</span>
              </button>
            </div>
          </nav>
        </div>

        {/* Bottom Helpline 181 Card */}
        <div className="sm-cad-helpline-card">
          <Headphones size={18} color="#344E41" strokeWidth={1.8} />
          <div style={{ fontSize: '0.68rem', color: '#5C6560', fontWeight: 500 }}>Helpline</div>
          <div style={{ fontSize: '1.02rem', fontWeight: 700, color: '#222925', lineHeight: 1.1 }}>181</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.64rem', fontWeight: 600, color: '#588157', marginTop: '1px' }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#588157' }} />
            <span>Online</span>
          </div>
        </div>
      </aside>

      {/* ======================================================== */}
      {/* RIGHT MAIN CAD WORKSPACE                                 */}
      {/* ======================================================== */}
      <div className="sm-cad-main-area">
        {/* Clean Minimal Top Header matching IMAGE 1 */}
        <header className="sm-cad-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background:
                  syncStatus === 'connected'
                    ? '#588157'
                    : syncStatus === 'connecting'
                    ? '#D97706'
                    : '#FF6F59'
              }}
            />
            <span style={{ fontSize: '0.78rem', fontWeight: 500, color: '#37413B' }}>
              {syncStatus === 'connected'
                ? 'Cloud Sync: Active'
                : syncStatus === 'connecting'
                ? 'Cloud Sync: Connecting…'
                : 'Cloud Sync: Offline'}
            </span>
            {isEditingChannel ? (
              <input
                type="text"
                value={channelDraft}
                onChange={(e) => setChannelDraft(e.target.value)}
                onBlur={() => {
                  setIsEditingChannel(false);
                  onChangeSyncChannel?.(channelDraft);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setIsEditingChannel(false);
                    onChangeSyncChannel?.(channelDraft);
                  }
                }}
                autoFocus
                style={{
                  border: '1px solid #588157',
                  borderRadius: '6px',
                  padding: '2px 7px',
                  fontSize: '0.7rem',
                  width: '110px',
                  outline: 'none'
                }}
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setChannelDraft(syncChannel);
                  setIsEditingChannel(true);
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#7B8580',
                  padding: '2px 4px',
                  fontSize: '0.68rem',
                  fontWeight: 500,
                  cursor: 'pointer'
                }}
                title="Click to edit pairing session room"
              >
                #{syncChannel}
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', position: 'relative' }}>
            {/* Notification Bell */}
            <button
              type="button"
              onClick={() => {
                setShowNotifMenu(!showNotifMenu);
                setShowOperatorMenu(false);
              }}
              style={{
                position: 'relative',
                background: 'none',
                border: 'none',
                color: '#222925',
                cursor: 'pointer',
                padding: '4px',
                display: 'flex',
                alignItems: 'center'
              }}
              title="Recent system & audit alerts"
            >
              <Bell size={17} strokeWidth={1.8} />
              {(activeReport?.auditTrail?.length || 0) > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: 0,
                    right: -2,
                    background: '#FF6F59',
                    color: '#FFFFFF',
                    fontSize: '0.58rem',
                    fontWeight: 700,
                    minWidth: '14px',
                    height: '14px',
                    borderRadius: '999px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0 3px'
                  }}
                >
                  {Math.min(9, activeReport?.auditTrail?.length || 1)}
                </span>
              )}
            </button>

            {/* Operator Profile */}
            <button
              type="button"
              onClick={() => {
                setShowOperatorMenu(!showOperatorMenu);
                setShowNotifMenu(false);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '7px',
                background: 'transparent',
                border: 'none',
                padding: '2px 4px',
                cursor: 'pointer'
              }}
            >
              <span
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: '50%',
                  background: '#E8EDE8',
                  color: '#344E41',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                {operatorSession.name.charAt(0)}
              </span>
              <span style={{ fontSize: '0.78rem', fontWeight: 500, color: '#222925' }}>Operator</span>
              <ChevronDown size={13} color="#5C6560" />
            </button>

            {showNotifMenu && (
              <div
                style={{
                  position: 'absolute',
                  top: '46px',
                  right: '110px',
                  width: '280px',
                  background: '#FFFFFF',
                  border: '1px solid rgba(31,40,35,0.12)',
                  borderRadius: '14px',
                  boxShadow: '0 12px 30px rgba(28,36,32,0.12)',
                  padding: '12px',
                  zIndex: 40
                }}
              >
                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#5C6560', marginBottom: '8px' }}>
                  RECENT ACTIVITY
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '180px', overflowY: 'auto' }}>
                  {(activeReport?.auditTrail || []).slice(-4).reverse().map((ev) => (
                    <div key={ev.id} style={{ fontSize: '0.72rem', padding: '6px', background: '#FCFBF7', borderRadius: '8px' }}>
                      <div style={{ fontWeight: 700, color: '#222925' }}>{ev.action.replace(/_/g, ' ')}</div>
                      <div style={{ fontSize: '0.66rem', color: '#5C6560' }}>{ev.details}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {showOperatorMenu && (
              <div
                style={{
                  position: 'absolute',
                  top: '46px',
                  right: 0,
                  width: '230px',
                  background: '#FFFFFF',
                  border: '1px solid rgba(31,40,35,0.12)',
                  borderRadius: '14px',
                  boxShadow: '0 12px 30px rgba(28,36,32,0.12)',
                  padding: '12px',
                  zIndex: 40
                }}
              >
                <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#222925' }}>{operatorSession.name}</div>
                <div style={{ fontSize: '0.72rem', color: '#5C6560', marginTop: '2px' }}>
                  {operatorSession.badge} · {operatorSession.station}
                </div>
                <div style={{ marginTop: '8px', fontSize: '0.7rem', fontWeight: 700, color: '#588157' }}>
                  ● On Duty ({operatorSession.role.replace('_', ' ')})
                </div>
              </div>
            )}
          </div>
        </header>

        {/* ======================================================== */}
        {/* TAB 1: DASHBOARD (REFERENCE MAIN WORKSPACE)              */}
        {/* ======================================================== */}
        {activeTab === 'console' && (
          <div className="sm-cad-body-scroll">
            {/* Clean Greeting Row matching IMAGE 1 */}
            <div>
              <h1 style={{ fontSize: '1.52rem', fontWeight: 600, letterSpacing: '-0.02em', margin: 0, color: '#1F2823' }}>
                {getTimeGreeting()}
              </h1>
              <p style={{ fontSize: '0.82rem', color: '#5C6560', margin: '3px 0 0', fontWeight: 400 }}>
                Here’s what’s happening with SAATHI today.
              </p>
            </div>

            {/* 3 Soft Pastel Summary Indicators */}
            <div className="sm-kpi-grid">
              <button type="button" onClick={() => setActiveTab('incidents')} className="sm-kpi-card coral">
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: '50%',
                      background: '#FF6F59',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}
                  >
                    <AlertCircle size={18} strokeWidth={2.2} />
                  </div>
                  <div>
                    <div style={{ fontSize: '1.28rem', fontWeight: 700, color: '#1F2823', lineHeight: 1.1 }}>
                      {hasInput ? Math.max(1, allReports.length) : allReports.length || 0}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: '#5C6560', fontWeight: 500 }}>Active Incidents</div>
                  </div>
                </div>
                <ChevronRight size={15} color="#7B8580" />
              </button>

              <button type="button" onClick={() => setActiveTab('livemap')} className="sm-kpi-card sage">
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: '50%',
                      background: '#588157',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}
                  >
                    <MapPin size={17} strokeWidth={2.1} />
                  </div>
                  <div>
                    <div style={{ fontSize: '1.28rem', fontWeight: 700, color: '#1F2823', lineHeight: 1.1 }}>
                      {nearbyServices.length > 0 ? nearbyServices.length : 12}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: '#5C6560', fontWeight: 500 }}>Total Locations</div>
                  </div>
                </div>
                <ChevronRight size={15} color="#7B8580" />
              </button>

              <button type="button" onClick={() => setActiveTab('resources')} className="sm-kpi-card sand">
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: '50%',
                      background: 'rgba(34, 41, 37, 0.08)',
                      color: '#2F3632',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}
                  >
                    <Users size={17} strokeWidth={2} />
                  </div>
                  <div>
                    <div style={{ fontSize: '1.28rem', fontWeight: 700, color: '#1F2823', lineHeight: 1.1 }}>
                      8
                    </div>
                    <div style={{ fontSize: '0.7rem', color: '#5C6560', fontWeight: 500 }}>Responders Active</div>
                  </div>
                </div>
                <ChevronRight size={15} color="#7B8580" />
              </button>
            </div>

            {/* Balanced ~62% / ~38% Dashboard Grid */}
            <div className="sm-dashboard-grid">
              {/* LEFT: Prominent Active Incident Workspace */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', minHeight: 0 }}>
                <div className="sm-incident-panel">
                  <div className="sm-incident-header-band">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <h2 style={{ fontSize: '1.02rem', fontWeight: 600, margin: 0, color: '#1F2823', letterSpacing: '-0.01em' }}>
                          Active Incident
                        </h2>
                        <span
                          style={{
                            fontSize: '0.68rem',
                            fontWeight: 600,
                            color: '#4F5B55',
                            background: '#EAEFE8',
                            padding: '2px 7px',
                            borderRadius: '5px',
                            fontVariantNumeric: 'tabular-nums'
                          }}
                        >
                          {reportCode}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.74rem', color: '#5C6560', marginTop: '4px' }}>
                        <MapPin size={12} color="#588157" />
                        <span>{extractedLocation || 'Paschim Vihar, New Delhi'}</span>
                        <span>•</span>
                        <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                          {hasInput ? `${formatDuration(callDuration)} active` : 'Standby'}
                        </span>
                      </div>
                    </div>

                    <span
                      className={`saathi-badge ${
                        effectiveUrgency === 'CRITICAL'
                          ? 'p1'
                          : effectiveUrgency === 'SEVERE'
                          ? 'p2'
                          : effectiveUrgency === 'MODERATE'
                          ? 'p3'
                          : 'p4'
                      }`}
                      title={safetyFloor?.active ? `Urgency floor locked: ${safetyFloor.ruleName}` : undefined}
                    >
                      {safetyFloor?.active ? `${urgencyBadgeLabel} · Locked` : urgencyBadgeLabel}
                    </span>
                  </div>

                  <div className="sm-incident-body">
                    {/* Distinct Tinted Live Transcript Strip */}
                    <div
                      className={`sm-transcript-strip ${hasInput && !triage?.callerConstraints?.canSpeakFreely ? 'coded' : ''}`}
                      style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Activity size={14} color={hasInput && !triage?.callerConstraints?.canSpeakFreely ? '#D97706' : '#588157'} />
                          <span style={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.03em', textTransform: 'uppercase', color: hasInput && !triage?.callerConstraints?.canSpeakFreely ? '#92400E' : '#344E41' }}>
                            Live Transcript
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          {hasInput && !triage?.callerConstraints?.canSpeakFreely && (
                            <span style={{ fontSize: '0.64rem', fontWeight: 700, color: '#92400E', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                              <Radio size={11} /> Coded / Whisper
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setShowTranscriptNoteInput((v) => !v)}
                            style={{ background: 'none', border: 'none', color: '#344E41', fontSize: '0.68rem', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                          >
                            {showTranscriptNoteInput ? 'Close' : '+ Note'}
                          </button>
                        </div>
                      </div>

                      <div style={{ fontSize: '0.84rem', color: hasInput ? '#1F2823' : '#505C56', lineHeight: 1.45, fontStyle: hasInput ? 'normal' : 'italic' }}>
                        {hasInput ? (
                          <HighlightedEmergencyText text={`“${rawCallerText}”`} />
                        ) : (
                          '“Listening on standby — speak or type on the Citizen Phone to stream live transcript.”'
                        )}
                      </div>

                      {notesList.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                          {notesList.map((n, i) => (
                            <span key={i} style={{ fontSize: '0.66rem', background: '#FFFFFF', color: '#344E41', padding: '2px 7px', borderRadius: '5px' }}>
                              Note: {n}
                            </span>
                          ))}
                        </div>
                      )}

                      {showTranscriptNoteInput && (
                        <div style={{ display: 'flex', gap: '6px', paddingTop: '4px' }}>
                          <input
                            type="text"
                            value={manualNote}
                            onChange={(e) => setManualNote(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleAddManualNote();
                            }}
                            placeholder="Add operator correction or note…"
                            style={{
                              flex: 1,
                              background: '#FFFFFF',
                              border: '1px solid rgba(34,41,37,0.14)',
                              borderRadius: '7px',
                              padding: '5px 9px',
                              fontSize: '0.72rem',
                              outline: 'none'
                            }}
                          />
                          <button
                            type="button"
                            onClick={handleAddManualNote}
                            className="saathi-btn saathi-btn-primary"
                            style={{ padding: '5px 10px', fontSize: '0.7rem' }}
                          >
                            Add
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Prominent Expanding Tactical Map Preview */}
                    <div
                      style={{
                        position: 'relative',
                        flex: 1,
                        minHeight: '220px',
                        borderRadius: '10px',
                        overflow: 'hidden',
                        border: '1px solid rgba(88,129,87,0.18)'
                      }}
                    >
                      <TacticalEmergencyMap
                        callerCoords={callerCoords}
                        locationAddress={extractedLocation || 'Paschim Vihar, New Delhi'}
                        nearbyServices={nearbyServices}
                        policeDispatched={isPoliceDispatched}
                        medicalDispatched={agencies?.medical?.status === 'DISPATCHED'}
                        accuracyMeters={activeReport?.location?.accuracyMeters || (isExtractedFromSpeech ? 1500 : 20)}
                        locationSource={activeReport?.location?.source || (isExtractedFromSpeech ? 'speech_extracted' : 'live_gps')}
                      />
                      <button
                        type="button"
                        onClick={() => setActiveTab('livemap')}
                        style={{
                          position: 'absolute',
                          top: '10px',
                          right: '10px',
                          zIndex: 500,
                          background: 'rgba(255,255,255,0.96)',
                          border: '1px solid rgba(34,41,37,0.14)',
                          borderRadius: '7px',
                          padding: '5px 11px',
                          fontSize: '0.7rem',
                          fontWeight: 600,
                          color: '#1F2823',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          boxShadow: '0 2px 8px rgba(34,41,37,0.10)'
                        }}
                      >
                        <span>View on Map</span>
                        <ChevronRight size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Distinct Footer Band: Timeline + Safety Disclosure Bar */}
                  <div className="sm-incident-timeline-band">
                    <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', paddingBottom: '10px' }}>
                      <div
                        style={{
                          position: 'absolute',
                          top: '9px',
                          left: '12.5%',
                          right: '12.5%',
                          height: '2px',
                          background: 'rgba(88, 129, 87, 0.24)',
                          zIndex: 0
                        }}
                      />
                      {[
                        { title: 'Alert', time: alertTime, done: true },
                        { title: 'Operator Connected', time: activeReport?.lifecycleState === 'acknowledged' || isPoliceDispatched ? alertTime : 'Pending', done: activeReport?.lifecycleState === 'acknowledged' || isPoliceDispatched },
                        { title: 'Location Shared', time: isLocationLocked ? alertTime : 'Pending', done: isLocationLocked },
                        { title: isPoliceDispatched ? 'Unit Dispatched' : 'In Progress', time: isPoliceDispatched ? 'Dispatched' : '', done: isPoliceDispatched, active: !isPoliceDispatched }
                      ].map((step, idx) => (
                        <div key={idx} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', position: 'relative', zIndex: 1 }}>
                          <div
                            style={{
                              width: 20,
                              height: 20,
                              borderRadius: '50%',
                              background: step.done ? '#588157' : '#FFFFFF',
                              border: step.active ? '2.5px solid #FF6F59' : step.done ? 'none' : '1.5px solid #C5CEC9',
                              color: '#FFFFFF',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              marginBottom: '5px'
                            }}
                          >
                            {step.done ? <Check size={11} strokeWidth={3} /> : step.active ? <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#FF6F59' }} /> : null}
                          </div>
                          <div style={{ fontSize: '0.69rem', fontWeight: step.active ? 700 : 500, color: '#1F2823', lineHeight: 1.2 }}>{step.title}</div>
                          {step.time && <div style={{ fontSize: '0.62rem', color: '#6E7873', marginTop: '1px', fontVariantNumeric: 'tabular-nums' }}>{step.time}</div>}
                        </div>
                      ))}
                    </div>

                    <div style={{ borderTop: '1px solid rgba(34,41,37,0.07)', paddingTop: '9px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => setShowExpandedTriage((v) => !v)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: hasInput && !triage?.callerConstraints?.canSpeakFreely ? '#92400E' : '#344E41',
                          fontSize: '0.73rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          padding: 0,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px'
                        }}
                      >
                        <span>
                          {showExpandedTriage
                            ? 'Hide Triage, SafeSignal & Handoff Controls'
                            : 'Open Triage, SafeSignal, Evidence & Handoff Controls'}
                        </span>
                        {hasInput && !triage?.callerConstraints?.canSpeakFreely && !showExpandedTriage && (
                          <span className="saathi-badge p2" style={{ fontSize: '0.6rem', padding: '1px 6px' }}>Coded Alert</span>
                        )}
                        {showExpandedTriage ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      </button>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {onAcknowledgeReport && (
                          <button
                            type="button"
                            onClick={onAcknowledgeReport}
                            style={{
                              background: activeReport?.lifecycleState === 'acknowledged' ? '#E1ECE7' : '#FFFFFF',
                              border: '1px solid rgba(88,129,87,0.28)',
                              color: '#2C4639',
                              borderRadius: '6px',
                              padding: '4px 10px',
                              fontSize: '0.68rem',
                              fontWeight: 600,
                              cursor: 'pointer'
                            }}
                          >
                            {activeReport?.lifecycleState === 'acknowledged' ? '✓ Ack' : 'Acknowledge'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleEscalateToP1}
                          disabled={effectiveUrgency === 'CRITICAL'}
                          style={{
                            background: '#FCE6E1',
                            border: '1px solid rgba(255,111,89,0.35)',
                            color: '#A62B19',
                            borderRadius: '6px',
                            padding: '4px 10px',
                            fontSize: '0.68rem',
                            fontWeight: 600,
                            cursor: effectiveUrgency === 'CRITICAL' ? 'default' : 'pointer',
                            opacity: effectiveUrgency === 'CRITICAL' ? 0.65 : 1
                          }}
                        >
                          {effectiveUrgency === 'CRITICAL' ? 'P1 Locked' : 'Escalate P1'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Expandable Full SafeSignal + Deterministic Engine Safety Panel */}
                {showExpandedTriage && (
                  <>
                    <div className="sm-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#222925' }}>
                          SafeSignal — Binary Caller Prompter
                        </span>
                        <span className="saathi-badge p4">10/10 Rules Enforced</span>
                      </div>
                      <div style={{ fontSize: '0.86rem', fontWeight: 600, color: '#222925' }}>
                        {!hasInput
                          ? '“Awaiting caller input to suggest first safe binary question”'
                          : questions && questions[0]
                          ? `“${questions[0].hinglishText || questions[0].questionText}”`
                          : '“Kya aap abhi khatre mein hain?”'}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                        <button
                          type="button"
                          onClick={() => handleSafeSignalSelect('Haan')}
                          style={{
                            background: selectedAnswer === 'Haan' ? '#FFF0ED' : '#FCFBF7',
                            border: selectedAnswer === 'Haan' ? '1.5px solid #FF6F59' : '1px solid rgba(34,41,37,0.1)',
                            borderRadius: '8px',
                            padding: '7px 9px',
                            textAlign: 'left',
                            cursor: 'pointer'
                          }}
                        >
                          <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#B53523' }}>[Y] Haan</div>
                          <div style={{ fontSize: '0.62rem', color: '#5C6560' }}>Escalate P1</div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSafeSignalSelect('Nahi')}
                          style={{
                            background: selectedAnswer === 'Nahi' ? '#EDF3F1' : '#FCFBF7',
                            border: selectedAnswer === 'Nahi' ? '1.5px solid #588157' : '1px solid rgba(34,41,37,0.1)',
                            borderRadius: '8px',
                            padding: '7px 9px',
                            textAlign: 'left',
                            cursor: 'pointer'
                          }}
                        >
                          <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#344E41' }}>[N] Nahi</div>
                          <div style={{ fontSize: '0.62rem', color: '#5C6560' }}>Hold &amp; monitor</div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSafeSignalSelect('NoAnswer')}
                          style={{
                            background: selectedAnswer === 'NoAnswer' ? '#EBE7D5' : '#FCFBF7',
                            border: '1px solid rgba(34,41,37,0.1)',
                            borderRadius: '8px',
                            padding: '7px 9px',
                            textAlign: 'left',
                            cursor: 'pointer'
                          }}
                        >
                          <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#222925' }}>[S] Silent</div>
                          <div style={{ fontSize: '0.62rem', color: '#5C6560' }}>Retry in 20s</div>
                        </button>
                      </div>
                      {questions && questions.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '4px', borderTop: '1px solid #EEF0E7' }}>
                          <div style={{ fontSize: '0.64rem', fontWeight: 700, color: '#737B73', letterSpacing: '0.03em' }}>
                            SAFESIGNAL QUEUE ({questions.length})
                          </div>
                          {questions.map((q) => (
                            <div
                              key={q.id}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: '8px',
                                background: '#FCFBF7',
                                border: '1px solid #E5E5DA',
                                borderRadius: '7px',
                                padding: '6px 9px',
                                fontSize: '0.72rem'
                              }}
                            >
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 600, color: '#26352D' }}>{q.hinglishText || q.questionText}</div>
                                <div style={{ fontSize: '0.62rem', color: '#737B73' }}>
                                  Status: {q.status.replace(/_/g, ' ')}{q.callerAnswer ? ` · Reply: ${q.callerAnswer}` : ''}
                                </div>
                              </div>
                              <div style={{ display: 'flex', gap: '5px', flexShrink: 0 }}>
                                {q.status === 'suggested' && (
                                  <button
                                    type="button"
                                    onClick={() => onApproveQuestion(q.id)}
                                    className="saathi-btn saathi-btn-outline"
                                    style={{ padding: '3px 8px', fontSize: '0.64rem' }}
                                  >
                                    Approve
                                  </button>
                                )}
                                {(q.status === 'suggested' || q.status === 'approved') && (
                                  <button
                                    type="button"
                                    onClick={() => onSendToCaller(q.id)}
                                    className="saathi-btn saathi-btn-primary"
                                    style={{ padding: '3px 8px', fontSize: '0.64rem' }}
                                  >
                                    Send
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', paddingTop: '4px' }}>
                        <span style={{ fontSize: '0.66rem', fontWeight: 600, padding: '2px 8px', borderRadius: '5px', background: '#FCFBF7', color: '#222925' }}>
                          Weapon: {weaponEv ? weaponEv.quoteHinglish : 'None'}
                        </span>
                        <span style={{ fontSize: '0.66rem', fontWeight: 600, padding: '2px 8px', borderRadius: '5px', background: '#FCFBF7', color: '#222925' }}>
                          Injury: {injuryEv ? injuryEv.label : 'None'}
                        </span>
                        <span style={{ fontSize: '0.66rem', fontWeight: 600, padding: '2px 8px', borderRadius: '5px', background: '#FCFBF7', color: '#222925' }}>
                          Children: {triage?.childrenAtRisk?.detected ? 'At Risk' : 'Unconfirmed'}
                        </span>
                      </div>
                    </div>

                    <TriageSafetyInsights
                      rawCallerText={rawCallerText}
                      extractedLocation={extractedLocation}
                      triage={triage}
                      agencies={agencies}
                      activeReport={activeReport}
                      reportCode={reportCode}
                      onOverridePriority={onOverridePriority}
                      onSendCustomQuestion={onSendCustomQuestion}
                      onOpenContinuity={() => setIsContinuityModalOpen(true)}
                    />
                  </>
                )}
              </div>

              {/* RIGHT COLUMN: QUICK ACTIONS, NEARBY RESOURCES & SAFETY STATUS */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div className="sm-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <h3 style={{ fontSize: '0.92rem', fontWeight: 600, margin: 0, color: '#1F2823' }}>Quick Actions</h3>
                  <div className="sm-quick-actions-grid">
                    <button
                      type="button"
                      onClick={() => {
                        onAcknowledgeReport?.();
                        onDispatchAgency('police');
                      }}
                      className="sm-quick-tile"
                    >
                      <span className="sm-quick-tile-icon">
                        <Phone size={15} strokeWidth={1.9} />
                      </span>
                      <span>Call 181</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (questions && questions[0] && onSendCustomQuestion) {
                          onSendCustomQuestion(questions[0].hinglishText || questions[0].questionText);
                          setIsCustomQuestionSent(true);
                          setTimeout(() => setIsCustomQuestionSent(false), 3000);
                        } else if (onSendCustomQuestion) {
                          onSendCustomQuestion('Kya aap abhi safe hain? (Haan / Nahi)');
                          setIsCustomQuestionSent(true);
                          setTimeout(() => setIsCustomQuestionSent(false), 3000);
                        }
                      }}
                      className="sm-quick-tile"
                    >
                      <span className="sm-quick-tile-icon">
                        <MessageSquare size={15} strokeWidth={1.9} />
                      </span>
                      <span>Chat</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (emergencyContacts[0] && activeReport) {
                          emergencyContactService.dispatchUnifiedAlert(emergencyContacts[0], activeReport);
                        } else {
                          setActiveTab('livemap');
                        }
                      }}
                      className="sm-quick-tile"
                    >
                      <span className="sm-quick-tile-icon">
                        <Send size={15} strokeWidth={1.9} />
                      </span>
                      <span>Send Location</span>
                    </button>
                  </div>
                  {isCustomQuestionSent && (
                    <div style={{ fontSize: '0.68rem', color: '#344E41', fontWeight: 600 }}>
                      ✓ SafeSignal question sent to citizen device.
                    </div>
                  )}
                </div>

                {/* Operational Nearby Resources List */}
                <div className="sm-resource-panel">
                  <div className="sm-resource-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                      <Shield size={15} color="#344E41" fill="#588157" fillOpacity={0.22} />
                      <h3 style={{ fontSize: '0.9rem', fontWeight: 600, margin: 0, color: '#1F2823' }}>Nearby Resources</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('resources')}
                      style={{ background: 'none', border: 'none', color: '#344E41', fontSize: '0.68rem', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                    >
                      View all
                    </button>
                  </div>

                  <div>
                    {displayResources.slice(0, 3).map((srv) => {
                      const dotColor = srv.type === 'hospital' ? '#FF6F59' : '#588157';
                      const isDispatched =
                        (srv.type === 'police' && agencies?.police?.status === 'DISPATCHED') ||
                        (srv.type === 'hospital' && agencies?.medical?.status === 'DISPATCHED') ||
                        (srv.type === 'shelter' && agencies?.shelter?.status === 'RESERVED') ||
                        (srv.type === 'legal' && agencies?.legalAid?.status === 'ASSIGNED');

                      return (
                        <div
                          key={srv.id}
                          onClick={() => handleResourceClick(srv.type)}
                          className="sm-resource-item"
                          title="Click to dispatch / update unit status"
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
                            <span style={{ width: 8, height: 8, borderRadius: '50%', background: dotColor, flexShrink: 0 }} />
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '0.79rem', fontWeight: 600, color: '#1F2823', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {srv.name.split('·')[0].split('(')[0].trim()}
                              </div>
                              <div style={{ fontSize: '0.67rem', color: '#64706A' }}>
                                {srv.categoryLabel}
                              </div>
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                            {isDispatched ? (
                              <span style={{ fontSize: '0.63rem', fontWeight: 600, color: '#2C4639', background: '#E1ECE7', padding: '2px 7px', borderRadius: '5px' }}>
                                Dispatched
                              </span>
                            ) : (
                              <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#4A5550', fontVariantNumeric: 'tabular-nums' }}>
                                {srv.distanceKm} km
                              </span>
                            )}
                            <ChevronRight size={14} color="#7B8580" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Compact Safety Protocol & Guardian Status Strip */}
                <div
                  style={{
                    background: '#F4EAE2',
                    border: '1px solid rgba(221, 190, 169, 0.65)',
                    borderRadius: '12px',
                    padding: '12px 15px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.03em', textTransform: 'uppercase', color: '#6B442A' }}>
                      Safety Protocol
                    </span>
                    <span style={{ fontSize: '0.66rem', fontWeight: 600, color: safetyFloor?.active ? '#A62B19' : '#344E41' }}>
                      {safetyFloor?.active ? 'Floor Locked' : 'SafeSignal R1–R10 Ready'}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.75rem', color: '#3F2D21', lineHeight: 1.4 }}>
                    {emergencyContacts[0]
                      ? `Primary Guardian: ${emergencyContacts[0].name} (${emergencyContacts[0].phone})`
                      : 'No trusted guardian configured yet on citizen device.'}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px' }}>
                    <span style={{ fontSize: '0.68rem', color: '#6B442A' }}>
                      {isLiveLocationSharing ? 'GPS stream live' : 'GPS standby / speech locality'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsContinuityModalOpen(true)}
                      style={{ background: 'none', border: 'none', color: '#344E41', fontSize: '0.68rem', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                    >
                      Continuity →
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 2: INCIDENTS DOCKET & AUDIT LOG                      */}
        {/* ======================================================== */}
        {activeTab === 'incidents' && (
          <div className="sm-cad-body-scroll">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h2 style={{ fontSize: '1.35rem', fontWeight: 800, margin: 0 }}>Incidents &amp; Audit Trail</h2>
                <p style={{ fontSize: '0.8rem', color: '#5C6560', margin: '2px 0 0' }}>
                  Append-only event docket for Case #{reportCode}
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                {docketActionToast && (
                  <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#344E41', background: '#E6EFEA', padding: '5px 10px', borderRadius: '6px' }}>
                    {docketActionToast}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const lines = [
                      `SAATHI 181 — INCIDENT DOCKET BRIEF`,
                      `Case ID: ${reportCode}`,
                      `Priority: ${effectiveUrgency}`,
                      `Location: ${extractedLocation || 'Unknown'}`,
                      `Lifecycle: ${activeReport?.lifecycleState || 'draft'}`,
                      `Statement: ${rawCallerText || 'None recorded'}`,
                      `Audit Events: ${filteredAudit.length}`,
                      ...filteredAudit.map((e) => `  [${e.timestamp}] ${e.actor.toUpperCase()}: ${e.details}`)
                    ];
                    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8;' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `saathi-docket-${reportCode}.txt`;
                    a.click();
                    URL.revokeObjectURL(url);
                    setDocketActionToast(`Exported saathi-docket-${reportCode}.txt`);
                    setTimeout(() => setDocketActionToast(null), 3500);
                  }}
                  className="saathi-btn saathi-btn-outline"
                >
                  Export Brief
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (onSendCustomQuestion) {
                      onSendCustomQuestion('Kya aap abhi safe hain? (Haan / Nahi)', 'Are you safe right now?');
                      setDocketActionToast('Silent SafeSignal check-in queued for caller view');
                      setTimeout(() => setDocketActionToast(null), 3500);
                    }
                  }}
                  className="saathi-btn saathi-btn-primary"
                >
                  Send Safe Check-in
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '260px 1fr', gap: '16px', alignItems: 'start' }}>
              <div className="sm-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.76rem', fontWeight: 800 }}>SHIFT DOCKET</span>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    {(['open', 'closed'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setIncidentFilter(f)}
                        style={{
                          background: incidentFilter === f ? '#588157' : '#FCFBF7',
                          color: incidentFilter === f ? '#FFFFFF' : '#5C6560',
                          border: 'none',
                          borderRadius: '999px',
                          padding: '3px 9px',
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          textTransform: 'capitalize'
                        }}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                <input
                  type="text"
                  value={incidentSearchQuery}
                  onChange={(e) => setIncidentSearchQuery(e.target.value)}
                  placeholder="Search ID, statement, place..."
                  style={{
                    background: '#FCFBF7',
                    border: '1px solid rgba(31,40,35,0.1)',
                    borderRadius: '10px',
                    padding: '7px 10px',
                    fontSize: '0.74rem',
                    outline: 'none'
                  }}
                />

                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                  {([
                    { id: 'all' as const, label: 'All Priorities' },
                    { id: 'CRITICAL' as const, label: 'P1 Critical' },
                    { id: 'SEVERE' as const, label: 'P2 High' }
                  ]).map((pf) => (
                    <button
                      key={pf.id}
                      type="button"
                      onClick={() => setIncidentPriorityFilter(pf.id)}
                      style={{
                        background: incidentPriorityFilter === pf.id ? '#E6EFEA' : '#FFFEFA',
                        color: incidentPriorityFilter === pf.id ? '#344E41' : '#737B73',
                        border: '1px solid #E5E5DA',
                        borderRadius: '6px',
                        padding: '2px 8px',
                        fontSize: '0.64rem',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      {pf.label}
                    </button>
                  ))}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {(allReports.length > 0 ? allReports : activeReport ? [activeReport] : [])
                    .filter((r) => {
                      if (incidentFilter === 'closed' && r.lifecycleState !== 'resolved') return false;
                      if (incidentFilter === 'open' && r.lifecycleState === 'resolved') return false;
                      if (incidentPriorityFilter !== 'all' && r.urgencyLevel !== incidentPriorityFilter) return false;
                      if (!incidentSearchQuery.trim()) return true;
                      const q = incidentSearchQuery.toLowerCase();
                      return (
                        r.id.toLowerCase().includes(q) ||
                        (r.callerText || '').toLowerCase().includes(q) ||
                        (r.location?.address || '').toLowerCase().includes(q)
                      );
                    })
                    .map((rep) => (
                      <button
                        key={rep.id}
                        type="button"
                        onClick={() => onSelectReport?.(rep.id)}
                        style={{
                          textAlign: 'left',
                          background: rep.id === activeReport?.id ? '#EDF3F1' : '#FCFBF7',
                          border: rep.id === activeReport?.id ? '1px solid #588157' : '1px solid rgba(31,40,35,0.08)',
                          borderRadius: '12px',
                          padding: '10px',
                          cursor: 'pointer'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#222925' }}>{rep.id}</span>
                          <span style={{ fontSize: '0.64rem', fontWeight: 800, color: rep.urgencyLevel === 'CRITICAL' ? '#B53523' : '#588157' }}>
                            {rep.urgencyLevel}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.7rem', color: '#5C6560', marginTop: '3px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {rep.callerText || 'Standby session'}
                        </div>
                      </button>
                    ))}
                </div>
              </div>

              <div className="sm-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '0.84rem', fontWeight: 800 }}>APPEND-ONLY EVENT LOG</span>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    {(['all', 'caller', 'operator', 'system', 'units'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setEventLogFilter(f)}
                        style={{
                          background: eventLogFilter === f ? '#588157' : '#FCFBF7',
                          color: eventLogFilter === f ? '#FFFFFF' : '#5C6560',
                          border: 'none',
                          borderRadius: '999px',
                          padding: '4px 10px',
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          textTransform: 'capitalize'
                        }}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {filteredAudit.length === 0 ? (
                    <div style={{ padding: '24px', textAlign: 'center', color: '#7B8580', fontSize: '0.8rem' }}>
                      No matching events recorded yet.
                    </div>
                  ) : (
                    filteredAudit.map((ev) => (
                      <div
                        key={ev.id}
                        style={{
                          background: '#FCFBF7',
                          borderRadius: '10px',
                          padding: '9px 12px',
                          display: 'flex',
                          gap: '10px',
                          alignItems: 'baseline',
                          fontSize: '0.76rem'
                        }}
                      >
                        <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '0.68rem', color: '#7B8580', flexShrink: 0 }}>
                          {new Date(ev.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </span>
                        <span style={{ fontWeight: 800, color: '#588157', textTransform: 'uppercase', fontSize: '0.68rem', minWidth: '64px' }}>
                          {ev.actor}
                        </span>
                        <span style={{ color: '#222925' }}>{ev.details}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 3: LIVE MAP                                          */}
        {/* ======================================================== */}
        {activeTab === 'livemap' && (
          <div className="sm-cad-body-scroll">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h2 style={{ fontSize: '1.35rem', fontWeight: 800, margin: 0 }}>Tactical Live Map</h2>
                <p style={{ fontSize: '0.8rem', color: '#5C6560', margin: '2px 0 0' }}>
                  {extractedLocation || 'Paschim Vihar, New Delhi'} · {isLiveLocationSharing ? 'Live GPS Streaming' : 'Estimated Coordinates'}
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => {
                    const next = prompt('Enter verified area or landmark:', extractedLocation);
                    if (next && next.trim() && onUpdateLocation) {
                      onUpdateLocation(next.trim());
                    }
                  }}
                  style={{
                    background: '#FFFFFF',
                    border: '1px solid rgba(31,40,35,0.14)',
                    borderRadius: '999px',
                    padding: '7px 14px',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Update Landmark
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('console')}
                  style={{
                    background: '#588157',
                    border: 'none',
                    color: '#FFFFFF',
                    borderRadius: '999px',
                    padding: '7px 14px',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}
                >
                  <Maximize2 size={13} />
                  <span>Back to Dashboard</span>
                </button>
              </div>
            </div>

            <div className="sm-card" style={{ padding: '10px', height: '460px' }}>
              <div style={{ height: '100%', borderRadius: '14px', overflow: 'hidden' }}>
                <TacticalEmergencyMap
                  callerCoords={callerCoords}
                  locationAddress={extractedLocation || 'Paschim Vihar, New Delhi'}
                  nearbyServices={nearbyServices}
                  policeDispatched={isPoliceDispatched}
                  medicalDispatched={agencies?.medical?.status === 'DISPATCHED'}
                  accuracyMeters={activeReport?.location?.accuracyMeters || (isExtractedFromSpeech ? 1500 : 20)}
                  locationSource={activeReport?.location?.source || (isExtractedFromSpeech ? 'speech_extracted' : 'live_gps')}
                />
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 4: RESOURCES & AGENCY DISPATCH                       */}
        {/* ======================================================== */}
        {activeTab === 'resources' && (
          <div className="sm-cad-body-scroll">
            <div>
              <h2 style={{ fontSize: '1.35rem', fontWeight: 800, margin: 0 }}>Emergency Resources &amp; Dispatch</h2>
              <p style={{ fontSize: '0.8rem', color: '#5C6560', margin: '2px 0 0' }}>
                Coordinate Police 112, Ambulance 108, Sakhi OSC 181, DLSA Legal Aid, and Guardian contacts.
              </p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '14px' }}>
              {[
                { key: 'police' as const, code: '112', title: 'Police PCR Unit', sub: agencies?.police?.unitType || 'PCR Van - PV-12', status: agencies?.police?.status, actionLabel: 'Request PCR', doneLabel: 'State Logged' },
                { key: 'medical' as const, code: '108', title: 'Medical Ambulance', sub: 'CATS ALS Trauma Support', status: agencies?.medical?.status, actionLabel: 'Request 108', doneLabel: 'State Logged' },
                { key: 'shelter' as const, code: '181', title: 'Sakhi Safe Shelter', sub: agencies?.shelter?.shelterName || 'Women Help Desk Shelter', status: agencies?.shelter?.status, actionLabel: 'Hold Bed', doneLabel: 'Reserved' },
                { key: 'legalAid' as const, code: 'DLSA', title: 'Legal Protection', sub: agencies?.legalAid?.counselorType || 'Protection Officer', status: agencies?.legalAid?.status, actionLabel: 'Assign Officer', doneLabel: 'Assigned' }
              ].map((ag) => {
                const isActive = ag.status === 'DISPATCHED' || ag.status === 'RESERVED' || ag.status === 'ASSIGNED';
                return (
                  <div key={ag.key} className="sm-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px', justifyContent: 'space-between' }}>
                    <div>
                      <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#588157', background: '#EDF3F1', padding: '2px 8px', borderRadius: '999px' }}>
                        {ag.code}
                      </span>
                      <div style={{ fontSize: '0.92rem', fontWeight: 700, marginTop: '8px', color: '#26352D' }}>{ag.title}</div>
                      <div style={{ fontSize: '0.74rem', color: '#737B73', marginTop: '2px' }}>{ag.sub}</div>
                      <div style={{ fontSize: '0.66rem', color: '#588157', fontWeight: 600, marginTop: '6px' }}>
                        Status: {(ag.status || 'NOT_REQUESTED').replace(/_/g, ' ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDispatchAgency(ag.key)}
                      style={{
                        background: isActive ? '#E6EFEA' : '#588157',
                        color: isActive ? '#344E41' : '#FFFFFF',
                        border: 'none',
                        borderRadius: '8px',
                        padding: '8px 12px',
                        fontSize: '0.76rem',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      {isActive ? `Update: ${ag.status?.replace(/_/g, ' ') || ag.doneLabel}` : ag.actionLabel}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="sm-card" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <h3 style={{ fontSize: '0.92rem', fontWeight: 800, margin: 0 }}>Nearby Verified Facilities</h3>
              {displayResources.map((srv) => (
                <div key={srv.id} className="sm-resource-item" onClick={() => handleResourceClick(srv.type)}>
                  <div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>{srv.name}</div>
                    <div style={{ fontSize: '0.7rem', color: '#5C6560' }}>{srv.address} · {srv.contactNumber}</div>
                  </div>
                  <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#588157' }}>
                    {srv.distanceKm} km (~{srv.etaMins}m)
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 5: REPORTS / WALLBOARD / SYSTEM HEALTH               */}
        {/* ======================================================== */}
        {activeTab === 'wallboard' && (
          <ShiftWallboardPanel
            allReports={allReports}
            activeReport={activeReport}
            callerCoords={callerCoords}
            extractedLocation={extractedLocation}
            nearbyServices={nearbyServices}
            syncStatus={syncStatus}
            isOnline={isOnline}
            sarvamStatus={sarvamStatus}
            onOpenIncidents={() => setActiveTab('incidents')}
          />
        )}

        {/* ======================================================== */}
        {/* TAB 6: REAL DETERMINISTIC STRESS LAB                     */}
        {/* ======================================================== */}
        {activeTab === 'stresslab' && (
          <RealStressLabPanel
            baseTriage={triage}
            baseAgencies={agencies}
            onApplySimulation={onApplySimulation}
          />
        )}

        {/* ======================================================== */}
        {/* TAB 7: SETTINGS                                          */}
        {/* ======================================================== */}
        {activeTab === 'settings' && (
          <div className="sm-cad-body-scroll">
            <div>
              <h2 style={{ fontSize: '1.35rem', fontWeight: 800, margin: 0 }}>Operator Console Settings</h2>
              <p style={{ fontSize: '0.8rem', color: '#5C6560', margin: '2px 0 0' }}>
                Station credentials, cloud sync pairing room, and manual priority override.
              </p>
            </div>

            <div className="sm-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '560px' }}>
              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#5C6560' }}>OPERATOR SESSION</div>
                <div style={{ fontSize: '0.92rem', fontWeight: 800, marginTop: '4px' }}>
                  {operatorSession.name} ({operatorSession.badge})
                </div>
                <div style={{ fontSize: '0.76rem', color: '#5C6560' }}>{operatorSession.station}</div>
              </div>

              <div style={{ borderTop: '1px solid rgba(31,40,35,0.08)', paddingTop: '12px' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#5C6560', marginBottom: '6px' }}>
                  CLOUD SYNC PAIRING ROOM
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    value={channelDraft}
                    onChange={(e) => setChannelDraft(e.target.value)}
                    style={{
                      flex: 1,
                      background: '#FCFBF7',
                      border: '1px solid rgba(31,40,35,0.12)',
                      borderRadius: '10px',
                      padding: '7px 11px',
                      fontSize: '0.78rem'
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => onChangeSyncChannel?.(channelDraft)}
                    style={{
                      background: '#588157',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: '10px',
                      padding: '7px 14px',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    Save Room
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {isContinuityModalOpen && (
        <IncidentContinuityModal
          onClose={() => setIsContinuityModalOpen(false)}
          piiMasked={true}
        />
      )}
    </div>
  );
};
