import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Phone,
  MessageSquare,
  Check,
  ArrowLeft,
  Volume2,
  Mic,
  MicOff,
  Send,
  LogOut,
  Keyboard,
  PhoneOff,
  MapPin,
  Radio,
  Users,
  Zap,
  Copy,
  Settings,
  Home,
  Clock,
  ChevronRight,
  EyeOff,
  ShieldAlert,
  RotateCcw
} from 'lucide-react';
import { speechService } from '../services/speechRecognitionService';
import { TacticalEmergencyMap } from './TacticalEmergencyMap';
import { deviceLocationService } from '../services/deviceLocationService';
import { emergencyContactService } from '../services/emergencyContactService';
import { EmergencyContactModal } from './EmergencyContactModal';
import { EmergencyHelpModal } from './EmergencyHelpModal';
import { SaathiShieldLogo } from './SaathiShieldLogo';
import { CalculatorDisguise } from './citizen/CalculatorDisguise';
import { HighlightedEmergencyText } from '../services/emergencyKeywordService';
import type { SyncStatus } from '../services/cloudSyncService';
import type { EmergencyServiceEntity } from '../services/locationService';
import type { SafeSignalQuestion, AgencyDispatchState, EmergencyContact } from '../types';
import type { EmergencyReport, ReportLifecycleState } from '../types/report';

export type CitizenScreenName = 'landing' | 'call' | 'chat' | 'confirm' | 'case' | 'settings';

const LIFECYCLE_LABELS: Record<ReportLifecycleState, { label: string; bg: string; color: string }> = {
  draft: { label: 'Draft', bg: '#F4F1DE', color: '#5C6560' },
  queued_locally: { label: 'Queued Locally (Offline)', bg: '#FEF3C7', color: '#92400E' },
  sending: { label: 'Sending…', bg: '#E6EFEA', color: '#2F5246' },
  submitted: { label: 'Submitted (Awaiting Ack)', bg: '#EDF3F1', color: '#344E41' },
  received: { label: 'Received by Control Room', bg: '#EDF3F1', color: '#344E41' },
  acknowledged: { label: 'Acknowledged by Operator', bg: '#EDF2EC', color: '#344E41' },
  in_progress: { label: 'In Progress', bg: '#E6EFEA', color: '#2F5246' },
  resolved: { label: 'Resolved', bg: '#EDF2EC', color: '#344E41' },
  failed: { label: 'Transmission Failed', bg: '#FDECEB', color: '#991B1B' }
};

interface UserPhoneViewProps {
  currentInputText: string;
  onUserInputChange: (text: string, contextHint?: string, audioUrl?: string, isFinal?: boolean) => void;
  extractedLocation: string;
  callerCoords: [number, number];
  questions: SafeSignalQuestion[];
  onCallerAnswer: (questionId: string, answer: string) => void;
  agencies: AgencyDispatchState;
  sarvamStatus: 'connected' | 'transcribing' | 'idle' | 'error';
  setSarvamStatus: (status: 'connected' | 'transcribing' | 'idle' | 'error') => void;
  isLiveLocationSharing?: boolean;
  onToggleLiveLocationSharing?: (sharing: boolean) => void;
  activeReport?: EmergencyReport;
  allReports?: EmergencyReport[];
  syncStatus?: SyncStatus;
  isOnline?: boolean;
  onStartNewSession?: () => void;
  onRetryReport?: () => void;
  onManualLandmarkEntered?: (landmark: string) => void;
  onGpsLocationAcquired?: (coords: [number, number], accuracy: number, address?: string) => void;
  operatorName?: string;
  locationError?: string;
  nearbyServices?: EmergencyServiceEntity[];
}

export const UserPhoneView: React.FC<UserPhoneViewProps> = ({
  currentInputText,
  onUserInputChange,
  extractedLocation,
  callerCoords,
  questions,
  onCallerAnswer,
  agencies,
  sarvamStatus,
  setSarvamStatus,
  isLiveLocationSharing,
  onToggleLiveLocationSharing,
  activeReport,
  allReports = [],
  syncStatus = 'disconnected',
  isOnline = true,
  onStartNewSession,
  onRetryReport,
  onManualLandmarkEntered,
  onGpsLocationAcquired,
  operatorName: _operatorName,
  nearbyServices = []
}) => {
  const [activeScreen, setActiveScreen] = useState<CitizenScreenName>('landing');
  const [selectedLanguage, setSelectedLanguage] = useState<'Hinglish' | 'Hindi' | 'English'>('Hinglish');

  // Call & Voice state
  const [callSeconds, setCallSeconds] = useState(0);
  const [isWhisperMode, setIsWhisperMode] = useState(false);
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<string>(currentInputText || '');

  // SOS Hold gesture state
  const [isHoldingSos, setIsHoldingSos] = useState(false);
  const sosHoldTimerRef = useRef<number | null>(null);
  const sosHoldFiredRef = useRef<boolean>(false);

  // Silent Chat state
  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState<Array<{ sender: 'user' | 'operator'; text: string; time: string }>>([]);
  const [answeredSafeSignal, setAnsweredSafeSignal] = useState<'Haan' | 'Nahi' | null>(null);
  const [isAreaShared, setIsAreaShared] = useState(false);
  const [isLocatingGps, setIsLocatingGps] = useState(false);
  const effectiveAreaShared = isAreaShared || Boolean(isLiveLocationSharing);
  const [hardwareTriggerToast, setHardwareTriggerToast] = useState<string | null>(null);
  const [isBgTriggerEnabled, setIsBgTriggerEnabled] = useState<boolean | null>(null);

  // Confirmation & Case state
  const [landmarkInput, setLandmarkInput] = useState('');
  const [callbackSafe, setCallbackSafe] = useState<boolean>(false);
  const [smsSafe, setSmsSafe] = useState<boolean>(true);
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);

  // Emergency Contacts state
  const [isContactModalOpen, setIsContactModalOpen] = useState(false);
  const [emergencyContacts, setEmergencyContacts] = useState<EmergencyContact[]>(() =>
    emergencyContactService.getContacts()
  );

  useEffect(() => {
    const unsub = emergencyContactService.subscribe((list) => {
      setEmergencyContacts(list);
    });
    return unsub;
  }, []);

  const [dispatchedContactIds, setDispatchedContactIds] = useState<Record<string, boolean>>({});
  const [copiedAlert, setCopiedAlert] = useState(false);
  const [isQuickExited, setIsQuickExited] = useState(false);

  // Digital Phone Clock
  const [phoneTime, setPhoneTime] = useState('09:41');
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const hrs = now.getHours().toString().padStart(2, '0');
      const mins = now.getMinutes().toString().padStart(2, '0');
      setPhoneTime(`${hrs}:${mins}`);
    };
    updateTime();
    const interval = setInterval(updateTime, 30000);
    return () => clearInterval(interval);
  }, []);

  // Call timer
  useEffect(() => {
    let interval: number | undefined;
    if (activeScreen === 'call') {
      interval = window.setInterval(() => {
        setCallSeconds((prev) => prev + 1);
      }, 1000);
    }
    return () => {
      if (interval) window.clearInterval(interval);
    };
  }, [activeScreen]);

  useEffect(() => {
    speechService.setLanguage(selectedLanguage);
  }, [selectedLanguage]);

  const transcriptRef = useRef<string>(transcript);
  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);

  useEffect(() => {
    if (isVoiceListening) return;
    if (currentInputText && currentInputText !== transcriptRef.current) {
      setTranscript(currentInputText);
      transcriptRef.current = currentInputText;
    }
  }, [currentInputText, isVoiceListening]);

  const hasAutoAcquiredGpsRef = useRef(false);
  const onGpsLocationAcquiredRef = useRef(onGpsLocationAcquired);
  useEffect(() => {
    onGpsLocationAcquiredRef.current = onGpsLocationAcquired;
  }, [onGpsLocationAcquired]);

  useEffect(() => {
    if (hasAutoAcquiredGpsRef.current) return;
    hasAutoAcquiredGpsRef.current = true;

    deviceLocationService.acquireGpsFix().then((loc) => {
      if ((loc.source === 'live_gps' || loc.source === 'gps_cached') && loc.coords) {
        setIsAreaShared(true);
        if (onGpsLocationAcquiredRef.current) {
          onGpsLocationAcquiredRef.current(loc.coords, loc.accuracyMeters, loc.address);
        }
      }
    }).catch(() => {});
  }, []);

  const handleDispatchUnifiedAlert = useCallback((contact: EmergencyContact) => {
    const targetReport: EmergencyReport = activeReport || {
      id: 'INC-SOS-181',
      idempotencyKey: `idemp-${Date.now()}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      lifecycleState: 'submitted',
      statusMessage: 'Immediate SOS triggered by citizen.',
      callerText: transcript || 'SOS: Urgent assistance requested.',
      location: {
        address: extractedLocation || 'Paschim Vihar, New Delhi',
        coords: callerCoords || [28.6692, 77.1068],
        accuracyMeters: 15,
        isLiveStreaming: true,
        source: 'live_gps',
        lastUpdated: new Date().toISOString()
      },
      triage: {
        urgencyLevel: 'CRITICAL',
        threats: ['Immediate distress assistance requested'],
        injuries: [],
        location: {
          raw: extractedLocation || 'Paschim Vihar',
          detectedAddress: extractedLocation || 'Paschim Vihar, New Delhi',
          confidence: 0.95,
          ambiguityScore: 5,
          landmarks: []
        },
        childrenAtRisk: { detected: false, details: 'None' },
        callerConstraints: { canSpeakFreely: false, whispering: false, silenceLikely: false, backgroundThreatPresent: false },
        missingDetails: [],
        evidenceLinks: []
      },
      safetyFloor: {
        active: true,
        ruleId: 'SF-SOS',
        ruleName: 'Direct Citizen SOS',
        enforcedLevel: 'CRITICAL',
        originalAILevel: 'CRITICAL',
        rationale: 'Citizen triggered 1-Tap Dual SOS',
        cannotOverrideDownward: false
      },
      aiConfidence: { score: 1.0, isUncertain: false, rationale: 'Citizen manual trigger' },
      urgencyLevel: 'CRITICAL',
      agencies: {
        police: { recommended: true, unitType: 'PCR Van', priority: 'IMMEDIATE', status: 'REQUESTED', eta: '4m' },
        medical: { recommended: false, priority: 'NONE', status: 'NOT_REQUESTED' },
        shelter: { recommended: false, shelterName: 'Safe Haven OSC', availableBeds: 4, status: 'NOT_REQUESTED' },
        legalAid: { recommended: false, counselorType: 'DLSA', status: 'NOT_REQUESTED' }
      },
      questions: [],
      auditTrail: [],
      retryCount: 0
    };

    emergencyContactService.dispatchUnifiedAlert(contact, targetReport);
    setDispatchedContactIds((prev) => ({ ...prev, [contact.id]: true }));
    setHardwareTriggerToast(`WhatsApp/SMS opened for ${contact.name} — please confirm send in app`);
    setTimeout(() => setHardwareTriggerToast(null), 4500);
  }, [activeReport, transcript, extractedLocation, callerCoords]);

  const currentVoiceMessageIdRef = useRef<string | null>(null);
  const parentInputThrottleRef = useRef<number | null>(null);
  const lastSpokenRef = useRef<string>('');

  const startLiveVoiceRecognition = useCallback(() => {
    setVoiceError(null);
    setSarvamStatus('transcribing');
    const voiceMsgId = `voice-${Date.now()}`;
    currentVoiceMessageIdRef.current = voiceMsgId;
    lastSpokenRef.current = '';

    const started = speechService.start(
      (result) => {
        const spoken = (result.transcript || '').trim();
        if (!spoken) return;
        if (spoken === lastSpokenRef.current && !result.isFinal) return;
        lastSpokenRef.current = spoken;

        setVoiceError(null);
        setTranscript(spoken);
        transcriptRef.current = spoken;

        if (result.isFinal) {
          if (parentInputThrottleRef.current) {
            window.clearTimeout(parentInputThrottleRef.current);
            parentInputThrottleRef.current = null;
          }
          onUserInputChange(spoken, undefined, undefined, true);
        } else {
          if (!parentInputThrottleRef.current) {
            parentInputThrottleRef.current = window.setTimeout(() => {
              parentInputThrottleRef.current = null;
              onUserInputChange(transcriptRef.current, undefined, undefined, false);
            }, 160);
          }
        }
        setSarvamStatus('connected');

        if (spoken && result.isFinal) {
          const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          const displayMsg = isWhisperMode ? `[whisper] 🎤 ${spoken}` : `🎤 ${spoken}`;
          setMessages((prev) => {
            const existingIdx = prev.findIndex((m: any) => m.id === voiceMsgId);
            if (existingIdx >= 0) {
              const currentMsg = prev[existingIdx];
              if (currentMsg.text === displayMsg) return prev;
              const next = [...prev];
              next[existingIdx] = { ...currentMsg, text: displayMsg, time: timeNow } as any;
              return next;
            }
            return [...prev, { id: voiceMsgId, sender: 'user', text: displayMsg, time: timeNow } as any];
          });
        }
      },
      (err) => {
        if (err === 'no-speech' || err === 'aborted') return;
        console.warn('Speech recognition warning:', err);
      },
      () => {
        setIsVoiceListening(false);
        currentVoiceMessageIdRef.current = null;
      }
    );

    if (started) {
      setIsVoiceListening(true);
    }
  }, [isWhisperMode, onUserInputChange, setSarvamStatus]);

  const stopLiveVoiceRecognition = useCallback(() => {
    speechService.stop();
    setIsVoiceListening(false);
    currentVoiceMessageIdRef.current = null;
  }, []);

  const handleToggleVoiceInput = () => {
    if (isVoiceListening) {
      stopLiveVoiceRecognition();
    } else {
      startLiveVoiceRecognition();
    }
  };

  // Hardware shortcut: Volume Up + Down chord / desktop ArrowUp+ArrowDown or double V
  useEffect(() => {
    let lastArrowUp = 0;
    let lastArrowDown = 0;
    let lastVPress = 0;
    let vCount = 0;

    const activateMicInstantly = () => {
      setActiveScreen('call');
      try {
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          navigator.vibrate([70]);
        }
      } catch (_err) {
        // Ignore vibration errors on unsupported devices
      }
      startLiveVoiceRecognition();
      setHardwareTriggerToast('Hardware Trigger: Mic activated — speak now');
      setTimeout(() => setHardwareTriggerToast(null), 3500);
    };

    const handleHardwareTrigger = () => activateMicInstantly();

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isTyping = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (isTyping) return;

      const now = Date.now();
      if (e.key === 'ArrowUp') {
        lastArrowUp = now;
        if (now - lastArrowDown < 500) activateMicInstantly();
      } else if (e.key === 'ArrowDown') {
        lastArrowDown = now;
        if (now - lastArrowUp < 500) activateMicInstantly();
      } else if (e.key.toLowerCase() === 'v') {
        if (now - lastVPress < 500) {
          vCount++;
          if (vCount >= 2) {
            activateMicInstantly();
            vCount = 0;
          }
        } else {
          vCount = 1;
        }
        lastVPress = now;
      }
    };

    window.addEventListener('saathi:hardware-mic-trigger', handleHardwareTrigger);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('saathi:hardware-mic-trigger', handleHardwareTrigger);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [startLiveVoiceRecognition]);

  const checkBgTriggerStatus = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && (window as any).SaathiNative?.isAccessibilityEnabled) {
        const enabled = Boolean((window as any).SaathiNative.isAccessibilityEnabled());
        setIsBgTriggerEnabled(enabled);
      }
    } catch (_err) {
      // Non-Android browser environment
    }
  }, []);

  useEffect(() => {
    checkBgTriggerStatus();
    const handleFocus = () => checkBgTriggerStatus();
    window.addEventListener('focus', handleFocus);
    const interval = setInterval(checkBgTriggerStatus, 3000);
    return () => {
      window.removeEventListener('focus', handleFocus);
      clearInterval(interval);
    };
  }, [checkBgTriggerStatus]);

  const handleOpenAccessibilitySettings = () => {
    try {
      if ((window as any).SaathiNative?.openAccessibilitySettings) {
        (window as any).SaathiNative.openAccessibilitySettings();
      } else {
        alert('To enable 24/7 background trigger: Go to Android Settings > Accessibility > Installed apps > Saathi Emergency Hardware Trigger -> Turn ON.');
      }
    } catch (_err) {
      // Fallback ignored
    }
  };

  const handleStartNewSessionClick = () => {
    stopLiveVoiceRecognition();
    speechService.reset();
    setTranscript('');
    transcriptRef.current = '';
    setMessages([]);
    setChatInput('');
    setCallSeconds(0);
    setAnsweredSafeSignal(null);
    setIsAreaShared(false);
    setIsLocatingGps(false);
    if (onStartNewSession) {
      onStartNewSession();
    }
  };

  const handleSendChatMessage = useCallback(() => {
    const val = chatInput.trim();
    if (!val) return;
    const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setMessages((prev) => [...prev, { sender: 'user', text: val, time: timeNow }]);

    const currentT = transcriptRef.current ? transcriptRef.current.trim() : '';
    const updated = currentT ? `${currentT}. ${val}` : val;
    setTranscript(updated);
    transcriptRef.current = updated;
    onUserInputChange(updated, undefined, undefined, true);
    setChatInput('');
  }, [chatInput, onUserInputChange]);

  const handleShareLiveLocation = async () => {
    setIsLocatingGps(true);
    try {
      const loc = await deviceLocationService.acquireGpsFix();
      if (loc.source === 'live_gps' || loc.source === 'gps_cached') {
        setIsAreaShared(true);
        if (onToggleLiveLocationSharing) {
          onToggleLiveLocationSharing(true);
        }
        if (onGpsLocationAcquired) {
          onGpsLocationAcquired(loc.coords, loc.accuracyMeters, loc.address);
        }
        const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const locMsg = `📍 Live Location Transmitted (GPS: ${loc.coords[0].toFixed(4)}, ${loc.coords[1].toFixed(4)} · ±${loc.accuracyMeters}m)`;
        setMessages((prev) => [...prev, { sender: 'user', text: locMsg, time: timeNow }]);
        const locSnippet = `[Live GPS Shared: ${loc.coords[0].toFixed(4)}, ${loc.coords[1].toFixed(4)}]`;
        const updated = transcript ? (transcript.includes(locSnippet) ? transcript : `${transcript}. ${locSnippet}`) : locSnippet;
        setTranscript(updated);
        transcriptRef.current = updated;
        onUserInputChange(updated, undefined, undefined, true);
      } else if (loc.error) {
        alert(loc.error);
      }
    } catch (err) {
      console.error('GPS acquisition error:', err);
      alert('Unable to acquire live location. Please check browser location permissions.');
    } finally {
      setIsLocatingGps(false);
    }
  };

  const triggerSilentSos = useCallback(() => {
    setActiveScreen('chat');
    const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const sosMsg = '[SILENT SOS] Immediate danger. Need assistance without speaking.';
    setMessages((prev) => [...prev, { sender: 'user', text: sosMsg, time: timeNow }]);
    setTranscript((prev) => {
      const updated = prev ? `${prev}. ${sosMsg}` : sosMsg;
      transcriptRef.current = updated;
      return updated;
    });
    onUserInputChange(sosMsg, undefined, undefined, true);
  }, [onUserInputChange]);

  const handleSosPressStart = () => {
    sosHoldFiredRef.current = false;
    setIsHoldingSos(true);
    sosHoldTimerRef.current = window.setTimeout(() => {
      sosHoldFiredRef.current = true;
      setIsHoldingSos(false);
      const sosText = transcriptRef.current || 'SOS: Urgent assistance needed right now.';
      onUserInputChange(sosText, undefined, undefined, true);
      if (emergencyContacts[0]) {
        handleDispatchUnifiedAlert(emergencyContacts[0]);
      }
      setActiveScreen('call');
      setCallSeconds(0);
      setTimeout(() => startLiveVoiceRecognition(), 180);
    }, 650);
  };

  const handleSosPressEnd = () => {
    if (sosHoldTimerRef.current) {
      window.clearTimeout(sosHoldTimerRef.current);
      sosHoldTimerRef.current = null;
    }
    setIsHoldingSos(false);
    if (!sosHoldFiredRef.current) {
      setActiveScreen('call');
      setCallSeconds(0);
    }
  };

  const handleQuickExit = () => setIsQuickExited(true);

  const handleSafeSignalAnswer = (ans: 'Haan' | 'Nahi') => {
    setAnsweredSafeSignal(ans);
    const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const currentQ = questions && questions[0];
    setMessages((prev) => [
      ...prev,
      ...(currentQ ? [{ sender: 'operator' as const, text: currentQ.hinglishText || currentQ.questionText, time: timeNow }] : []),
      { sender: 'user' as const, text: ans === 'Haan' ? 'Haan (Yes)' : 'Nahi (No)', time: timeNow }
    ]);
    if (currentQ) {
      onCallerAnswer(currentQ.id, ans === 'Haan' ? 'YES' : 'NO');
    }
  };

  const formattedCallTimer = `${Math.floor(callSeconds / 60).toString().padStart(2, '0')}:${(callSeconds % 60).toString().padStart(2, '0')}`;
  const dynamicEvidence = activeReport?.triage.evidenceLinks || [];
  const hasPoliceDispatched = agencies?.police?.status === 'DISPATCHED';
  const hasAcknowledged =
    activeReport?.lifecycleState === 'acknowledged' ||
    activeReport?.lifecycleState === 'in_progress' ||
    activeReport?.lifecycleState === 'resolved' ||
    hasPoliceDispatched;

  const voiceStateLabel = !isOnline
    ? 'Connection interrupted — offline fallback available'
    : syncStatus === 'connecting'
    ? 'Connecting…'
    : syncStatus === 'error'
    ? 'Reconnecting…'
    : isVoiceListening
    ? sarvamStatus === 'transcribing'
      ? 'Transcribing live audio'
      : 'Listening — speak in Hindi, Hinglish, or English'
    : hasAcknowledged
    ? 'Connected to operator'
    : 'Ready — tap microphone to speak';

  if (isQuickExited) {
    return (
      <div className="citizen-native-app" style={{ background: '#FFFFFF', minHeight: '100vh', width: '100%', padding: 0 }}>
        <div className="smartphone-device-frame">
          <div className="smartphone-inner-screen" style={{ background: '#FFFFFF' }}>
            <CalculatorDisguise onExitDisguise={() => setIsQuickExited(false)} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="citizen-native-app">
      {hardwareTriggerToast && (
        <div
          style={{
            position: 'fixed',
            top: 'calc(var(--safe-top, 48px) + 8px)',
            left: '16px',
            right: '16px',
            zIndex: 99999,
            background: '#588157',
            color: '#ffffff',
            padding: '10px 14px',
            borderRadius: '14px',
            boxShadow: '0 10px 25px rgba(74, 107, 93, 0.35)',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontWeight: 700,
            fontSize: '0.8rem'
          }}
        >
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#86efac' }} />
          <span>{hardwareTriggerToast}</span>
        </div>
      )}

      <div className="smartphone-device-frame">
        <div className="smartphone-inner-screen">
          <div className="smartphone-status-bar">
            <span>{phoneTime}</span>
            <div className="status-bar-notch" />
            <div className="status-bar-right-icons">
              <span>5G</span>
              <div className="battery-icon-pill">
                <div className="battery-fill-level" />
              </div>
            </div>
          </div>

          <div className="sm-phone-root">
            {/* ======================================================== */}
            {/* SCREEN 1: HOME (SOFT MINIMAL REFERENCE DESIGN)           */}
            {/* ======================================================== */}
            {activeScreen === 'landing' && (
              <>
                <div className="sm-phone-topbar">
                  <div className="sm-brand-lockup">
                    <SaathiShieldLogo size={24} />
                    <span className="sm-brand-name">SAATHI</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    {(transcript || messages.length > 0) && (
                      <button
                        onClick={handleStartNewSessionClick}
                        title="Start fresh session"
                        style={{
                          background: '#EDF3F1',
                          border: 'none',
                          color: '#344E41',
                          borderRadius: '6px',
                          padding: '3px 7px',
                          fontSize: '0.62rem',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        New
                      </button>
                    )}
                    <button
                      onClick={() => setActiveScreen('settings')}
                      className="sm-icon-btn"
                      title="Settings & Quick Exit"
                    >
                      <Settings size={17} strokeWidth={1.9} />
                    </button>
                  </div>
                </div>

                <div className="sm-phone-scroll" style={{ justifyContent: 'space-between' }}>
                  <div className="sm-phone-hero">
                    <h1>You’re not alone.</h1>
                    <p>Call for help, anytime.</p>
                  </div>

                  {(transcript || messages.length > 0) && (
                    <div
                      style={{
                        background: '#FFFFFF',
                        border: '1px solid rgba(88,129,87,0.2)',
                        borderRadius: '10px',
                        padding: '8px 10px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px'
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: '0.58rem', fontWeight: 700, color: '#588157' }}>
                          ACTIVE · {activeReport?.id || 'SA-LIVE'}
                        </div>
                        <div style={{ fontSize: '0.68rem', color: '#222925', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {transcript || 'Active distress chat'}
                        </div>
                      </div>
                      <button
                        onClick={() => setActiveScreen('chat')}
                        style={{
                          background: '#588157',
                          color: '#FFFFFF',
                          border: 'none',
                          borderRadius: '6px',
                          padding: '4px 9px',
                          fontSize: '0.64rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          flexShrink: 0
                        }}
                      >
                        Resume
                      </button>
                    </div>
                  )}

                  {/* Centerpiece Circular Cayenne Pop SOS Button */}
                  <div className="sm-sos-stage">
                    <div className={`sm-sos-halo-outer ${isHoldingSos ? 'holding' : ''}`}>
                      <div className="sm-sos-halo-mid">
                        <button
                          type="button"
                          onMouseDown={handleSosPressStart}
                          onMouseUp={handleSosPressEnd}
                          onMouseLeave={() => {
                            if (sosHoldTimerRef.current) {
                              window.clearTimeout(sosHoldTimerRef.current);
                              sosHoldTimerRef.current = null;
                            }
                            setIsHoldingSos(false);
                          }}
                          onTouchStart={handleSosPressStart}
                          onTouchEnd={handleSosPressEnd}
                          className="sm-sos-core-btn"
                          title="Tap for 181 Call or Press & Hold for Immediate Dual SOS"
                        >
                          <Phone size={20} strokeWidth={2.2} style={{ transform: 'rotate(-8deg)' }} />
                          <span className="sm-sos-core-label">SOS</span>
                        </button>
                      </div>
                    </div>
                    <div className="sm-sos-subhint">
                      {isHoldingSos ? 'Activating SOS…' : 'Press and hold'}
                    </div>
                  </div>

                  {/* Action Stack matching IMAGE 1 */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveScreen('call');
                        setCallSeconds(0);
                        setTimeout(() => startLiveVoiceRecognition(), 200);
                      }}
                      className="sm-speak-pill-btn"
                    >
                      <Mic size={16} color="#222925" strokeWidth={2} className={isVoiceListening ? 'mic-recording-pulse' : ''} />
                      <span>Speak for Help</span>
                    </button>

                    <div className="sm-dual-action-row">
                      <button
                        type="button"
                        onClick={() => setActiveScreen('chat')}
                        className="sm-soft-card-btn"
                      >
                        <MessageSquare size={15} color="#222925" strokeWidth={1.8} />
                        <span>Chat</span>
                      </button>

                      <button
                        type="button"
                        onClick={triggerSilentSos}
                        className="sm-soft-card-btn"
                        title="Opens silent chat with urgent flag — no sound or vibration"
                      >
                        <EyeOff size={15} color="#222925" strokeWidth={1.8} />
                        <span>Silent SOS</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsContactModalOpen(true)}
                      className="sm-contacts-bar"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Phone size={15} color="#222925" strokeWidth={1.8} />
                        <span style={{ fontSize: '0.76rem', fontWeight: 500 }}>Emergency Contacts</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#5C6560' }}>
                        <span style={{ fontSize: '0.74rem', fontWeight: 600 }}>{emergencyContacts.length}</span>
                        <ChevronRight size={14} />
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={handleShareLiveLocation}
                      disabled={isLocatingGps}
                      className="sm-location-status-pill"
                      title="Tap to refresh or toggle live GPS sharing"
                    >
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: '50%',
                          background: effectiveAreaShared ? '#588157' : '#D97706'
                        }}
                      />
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: '50%',
                          background: effectiveAreaShared ? '#7EA692' : '#E9B97C'
                        }}
                      />
                      <span>
                        {isLocatingGps
                          ? 'Acquiring Live GPS…'
                          : effectiveAreaShared
                          ? 'Location Sharing Active'
                          : 'Location Sharing Standby'}
                      </span>
                    </button>

                    {!isOnline && (
                      <button
                        type="button"
                        onClick={() => setIsHelpModalOpen(true)}
                        style={{
                          background: '#FFF0ED',
                          border: '1px solid rgba(255,111,89,0.3)',
                          color: '#B53523',
                          borderRadius: '10px',
                          padding: '6px 10px',
                          fontSize: '0.68rem',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        Offline — Open 112 SMS Fallback
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}

            {/* ======================================================== */}
            {/* SCREEN 2: LIVE CALL / SPEAK FOR HELP                     */}
            {/* ======================================================== */}
            {activeScreen === 'call' && (
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#FCFBF7' }}>
                <div className="sm-phone-topbar" style={{ borderBottom: '1px solid rgba(31,40,35,0.08)', paddingBottom: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <button onClick={() => setActiveScreen('landing')} className="sm-icon-btn" title="Back">
                      <ArrowLeft size={15} />
                    </button>
                    <div>
                      <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#222925' }}>181 Women Helpline</div>
                      <div style={{ fontSize: '0.68rem', color: !isOnline ? '#B53523' : '#588157', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <span style={{ width: 6, height: 6, borderRadius: '50%', background: !isOnline ? '#DC2626' : hasAcknowledged ? '#588157' : '#D97706' }} />
                        <span>{hasAcknowledged ? `Connected to operator · ${formattedCallTimer}` : `${voiceStateLabel} · ${formattedCallTimer}`}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={handleQuickExit}
                    style={{
                      background: '#FFF0ED',
                      border: '1px solid rgba(234,77,67,0.25)',
                      color: '#B53523',
                      borderRadius: '999px',
                      padding: '4px 10px',
                      fontSize: '0.66rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    Quick exit
                  </button>
                </div>

                <div className="sm-phone-scroll" style={{ paddingTop: '12px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '8px 0' }}>
                    <div
                      style={{
                        width: 122,
                        height: 122,
                        borderRadius: '50%',
                        background: isVoiceListening ? 'rgba(234, 77, 67, 0.12)' : 'rgba(74, 107, 93, 0.1)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                    >
                      <button
                        onClick={handleToggleVoiceInput}
                        className={isVoiceListening ? 'mic-recording-pulse' : ''}
                        style={{
                          width: 82,
                          height: 82,
                          borderRadius: '50%',
                          border: 'none',
                          background: isVoiceListening ? '#FF6F59' : '#588157',
                          color: '#FFFFFF',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          boxShadow: '0 8px 20px rgba(31,40,35,0.16)'
                        }}
                        title={isVoiceListening ? 'Tap to stop mic' : 'Tap to speak'}
                      >
                        {isVoiceListening ? <Radio size={28} /> : <Mic size={28} />}
                      </button>
                    </div>

                    <div className={`saathi-waveform ${isVoiceListening ? 'active' : ''}`} style={{ marginTop: '10px' }} aria-hidden={!isVoiceListening}>
                      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                        <span key={i} className="saathi-wave-bar" style={{ background: isVoiceListening ? '#FF6F59' : '#A3C4BC' }} />
                      ))}
                    </div>

                    <div style={{ fontSize: '0.72rem', fontWeight: 600, color: isVoiceListening ? '#B53523' : '#588157', marginTop: '6px', textAlign: 'center' }}>
                      {voiceStateLabel}
                    </div>
                    {voiceError && (
                      <div style={{ fontSize: '0.68rem', color: '#B53523', marginTop: '4px', textAlign: 'center' }}>
                        {voiceError}
                      </div>
                    )}
                  </div>

                  <div className="sm-card" style={{ padding: '14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <span style={{ fontSize: '0.64rem', fontWeight: 800, color: '#5C6560', letterSpacing: '0.05em' }}>
                        WHAT WE HEARD
                      </span>
                      {isVoiceListening && (
                        <span style={{ fontSize: '0.62rem', color: '#FF6F59', fontWeight: 800 }}>● REC LIVE</span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.84rem', color: transcript ? '#222925' : '#7B8580', lineHeight: 1.5, minHeight: '38px' }}>
                      {transcript ? (
                        <HighlightedEmergencyText text={transcript} fallbackStyle={{ color: '#222925' }} />
                      ) : (
                        <span style={{ fontStyle: 'italic' }}>
                          Speak in Hindi, Hinglish, or English — or tap Type instead below.
                        </span>
                      )}
                    </div>
                  </div>

                  {questions && questions[0] && (
                    <div
                      style={{
                        background: '#EDF3F1',
                        border: '1px solid rgba(74,107,93,0.22)',
                        borderRadius: '14px',
                        padding: '12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px'
                      }}
                    >
                      <div style={{ fontSize: '0.62rem', fontWeight: 800, color: '#344E41', letterSpacing: '0.04em' }}>
                        {questions[0].category === 'custom_operator_inquiry' ? 'OPERATOR DIRECT INQUIRY' : 'OPERATOR SAFESIGNAL QUESTION'}
                      </div>
                      <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#222925' }}>
                        {questions[0].hinglishText || questions[0].questionText}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        <button
                          onClick={() => handleSafeSignalAnswer('Haan')}
                          style={{
                            background: '#FF6F59',
                            color: '#FFFFFF',
                            border: 'none',
                            borderRadius: '10px',
                            padding: '8px',
                            fontWeight: 700,
                            fontSize: '0.8rem',
                            cursor: 'pointer'
                          }}
                        >
                          Haan (Yes)
                        </button>
                        <button
                          onClick={() => handleSafeSignalAnswer('Nahi')}
                          style={{
                            background: '#FFFFFF',
                            color: '#222925',
                            border: '1px solid rgba(31,40,35,0.14)',
                            borderRadius: '10px',
                            padding: '8px',
                            fontWeight: 700,
                            fontSize: '0.8rem',
                            cursor: 'pointer'
                          }}
                        >
                          Nahi (No)
                        </button>
                      </div>
                    </div>
                  )}

                  <div
                    className="sm-card"
                    style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                  >
                    <div>
                      <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#222925' }}>Whisper mode</div>
                      <div style={{ fontSize: '0.66rem', color: '#5C6560' }}>Flags coded/quiet speech for operator</div>
                    </div>
                    <button
                      onClick={() => {
                        const next = !isWhisperMode;
                        setIsWhisperMode(next);
                        if (next && transcript && !transcript.includes('[whisper]')) {
                          const updated = `[whisper] ${transcript}`;
                          setTranscript(updated);
                          onUserInputChange(updated, undefined, undefined, true);
                        }
                      }}
                      style={{
                        width: 44,
                        height: 24,
                        borderRadius: 12,
                        background: isWhisperMode ? '#588157' : '#CBD2CB',
                        border: 'none',
                        position: 'relative',
                        cursor: 'pointer'
                      }}
                    >
                      <div
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 10,
                          background: '#ffffff',
                          position: 'absolute',
                          top: 2,
                          left: isWhisperMode ? 22 : 2,
                          transition: 'left 0.15s ease'
                        }}
                      />
                    </button>
                  </div>
                </div>

                <div style={{ padding: '10px 16px 12px', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', background: '#FFFFFF', borderTop: '1px solid rgba(31,40,35,0.08)' }}>
                  <button
                    onClick={handleToggleVoiceInput}
                    style={{
                      background: isVoiceListening ? '#FFF0ED' : '#EDF3F1',
                      color: isVoiceListening ? '#B53523' : '#344E41',
                      border: 'none',
                      borderRadius: '12px',
                      padding: '10px 6px',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '4px',
                      cursor: 'pointer'
                    }}
                  >
                    {isVoiceListening ? <MicOff size={16} /> : <Mic size={16} />}
                    <span>{isVoiceListening ? 'Stop Mic' : 'Start Mic'}</span>
                  </button>

                  <button
                    onClick={() => setActiveScreen('chat')}
                    style={{
                      background: '#FCFBF7',
                      color: '#222925',
                      border: '1px solid rgba(31,40,35,0.1)',
                      borderRadius: '12px',
                      padding: '10px 6px',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '4px',
                      cursor: 'pointer'
                    }}
                  >
                    <Keyboard size={16} />
                    <span>Type instead</span>
                  </button>

                  <button
                    onClick={() => {
                      stopLiveVoiceRecognition();
                      setActiveScreen('confirm');
                    }}
                    style={{
                      background: '#FF6F59',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: '12px',
                      padding: '10px 6px',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '4px',
                      cursor: 'pointer'
                    }}
                  >
                    <PhoneOff size={16} />
                    <span>End call</span>
                  </button>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* SCREEN 3: SILENT CHAT                                    */}
            {/* ======================================================== */}
            {activeScreen === 'chat' && (
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#FCFBF7' }}>
                <div className="sm-phone-topbar" style={{ background: '#FFFFFF', borderBottom: '1px solid rgba(31,40,35,0.08)', paddingBottom: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button onClick={() => setActiveScreen('landing')} className="sm-icon-btn" title="Back to Home">
                      <ArrowLeft size={15} />
                    </button>
                    <div>
                      <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#222925' }}>181 · Silent chat</div>
                      <div style={{ fontSize: '0.66rem', color: '#588157', fontWeight: 700 }}>● Operator reading live</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      onClick={handleStartNewSessionClick}
                      style={{
                        background: '#EDF3F1',
                        border: 'none',
                        color: '#344E41',
                        borderRadius: '999px',
                        padding: '4px 9px',
                        fontSize: '0.64rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      + New
                    </button>
                    <button
                      onClick={handleQuickExit}
                      style={{
                        background: '#FFF0ED',
                        border: 'none',
                        color: '#B53523',
                        borderRadius: '999px',
                        padding: '4px 9px',
                        fontSize: '0.64rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      Quick exit
                    </button>
                  </div>
                </div>

                <div style={{ background: '#EDF3F1', color: '#344E41', fontSize: '0.66rem', fontWeight: 600, padding: '6px 14px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Volume2 size={12} />
                  <span>No sound, no vibration. Messages hide on Quick Exit.</span>
                </div>

                <div className="sm-phone-scroll" style={{ paddingTop: '10px' }}>
                  <div style={{ textAlign: 'center', fontSize: '0.64rem', color: '#7B8580' }}>Today {phoneTime}</div>

                  {messages.length === 0 ? (
                    <div className="sm-card" style={{ textAlign: 'center', padding: '16px' }}>
                      <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#222925', marginBottom: '4px' }}>
                        181 Helpline Connected
                      </div>
                      <div style={{ fontSize: '0.72rem', color: '#5C6560', lineHeight: 1.4 }}>
                        Type or tap a quick chip below. Everything you share is triaged live for help.
                      </div>
                    </div>
                  ) : (
                    messages.map((m, idx) => (
                      <div
                        key={idx}
                        style={{
                          alignSelf: m.sender === 'user' ? 'flex-end' : 'flex-start',
                          maxWidth: '84%',
                          background: m.sender === 'user' ? '#588157' : '#FFFFFF',
                          color: m.sender === 'user' ? '#FFFFFF' : '#222925',
                          border: m.sender === 'user' ? 'none' : '1px solid rgba(31,40,35,0.08)',
                          borderRadius: '14px',
                          padding: '9px 12px',
                          fontSize: '0.78rem',
                          lineHeight: 1.4,
                          boxShadow: '0 2px 6px rgba(28,36,32,0.04)'
                        }}
                      >
                        <div>
                          {m.sender === 'user' ? (
                            <HighlightedEmergencyText text={m.text} fallbackStyle={{ color: '#FFFFFF' }} />
                          ) : (
                            m.text
                          )}
                        </div>
                        <div style={{ fontSize: '0.58rem', textAlign: 'right', marginTop: '3px', opacity: 0.75 }}>{m.time}</div>
                      </div>
                    ))
                  )}

                  {effectiveAreaShared && (
                    <div className="sm-card" style={{ padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.66rem', fontWeight: 800, color: '#588157', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <MapPin size={12} /> LIVE LOCATION SHARED
                        </span>
                        <span style={{ fontSize: '0.62rem', color: '#5C6560' }}>
                          ±{activeReport?.location.accuracyMeters || 15}m
                        </span>
                      </div>
                      <div style={{ height: '110px', borderRadius: '10px', overflow: 'hidden', border: '1px solid rgba(31,40,35,0.08)' }}>
                        <TacticalEmergencyMap
                          callerCoords={callerCoords}
                          locationAddress={extractedLocation || 'Locating...'}
                          nearbyServices={nearbyServices}
                          policeDispatched={agencies?.police?.status === 'DISPATCHED'}
                          medicalDispatched={agencies?.medical?.status === 'DISPATCHED'}
                        />
                      </div>
                      {nearbyServices.slice(0, 3).map((srv) => (
                        <div
                          key={srv.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            fontSize: '0.68rem',
                            background: '#FCFBF7',
                            padding: '6px 8px',
                            borderRadius: '8px'
                          }}
                        >
                          <span style={{ fontWeight: 700, color: '#222925' }}>{srv.name.split('(')[0].trim()}</span>
                          <span style={{ color: '#588157', fontWeight: 700 }}>{srv.distanceKm} km · ~{srv.etaMins}m</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="sm-card" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {questions && questions[0] && (
                      <div>
                        <div style={{ fontSize: '0.62rem', fontWeight: 800, color: '#588157', marginBottom: '2px' }}>
                          SAFESIGNAL QUESTION
                        </div>
                        <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#222925' }}>
                          {questions[0].hinglishText || questions[0].questionText}
                        </div>
                      </div>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <button
                        onClick={() => handleSafeSignalAnswer('Haan')}
                        style={{
                          background: answeredSafeSignal === 'Haan' ? '#E85A45' : '#FF6F59',
                          color: '#FFFFFF',
                          border: 'none',
                          borderRadius: '10px',
                          padding: '9px',
                          fontWeight: 700,
                          fontSize: '0.82rem',
                          cursor: 'pointer'
                        }}
                      >
                        Haan
                      </button>
                      <button
                        onClick={() => handleSafeSignalAnswer('Nahi')}
                        style={{
                          background: answeredSafeSignal === 'Nahi' ? '#EDF3F1' : '#FCFBF7',
                          color: '#222925',
                          border: '1px solid rgba(31,40,35,0.14)',
                          borderRadius: '10px',
                          padding: '9px',
                          fontWeight: 700,
                          fontSize: '0.82rem',
                          cursor: 'pointer'
                        }}
                      >
                        Nahi
                      </button>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      <button
                        onClick={handleShareLiveLocation}
                        disabled={isLocatingGps}
                        style={{
                          background: effectiveAreaShared ? '#EDF3F1' : '#FCFBF7',
                          color: '#344E41',
                          border: '1px solid rgba(74,107,93,0.25)',
                          borderRadius: '999px',
                          padding: '5px 10px',
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          cursor: 'pointer'
                        }}
                      >
                        <MapPin size={11} />
                        <span>{isLocatingGps ? 'Locating...' : effectiveAreaShared ? 'GPS Active' : 'Share GPS'}</span>
                      </button>
                      {["Can't talk", 'He is here', 'Need ambulance'].map((chip) => (
                        <button
                          key={chip}
                          onClick={() => {
                            const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                            setMessages((prev) => [...prev, { sender: 'user', text: chip, time: timeNow }]);
                            const updated = transcript ? `${transcript}. ${chip}` : chip;
                            setTranscript(updated);
                            transcriptRef.current = updated;
                            onUserInputChange(updated, undefined, undefined, true);
                          }}
                          style={{
                            background: '#FCFBF7',
                            color: '#222925',
                            border: '1px solid rgba(31,40,35,0.1)',
                            borderRadius: '999px',
                            padding: '5px 10px',
                            fontSize: '0.68rem',
                            fontWeight: 600,
                            cursor: 'pointer'
                          }}
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  </div>

                  {emergencyContacts[0] && (
                    <div className="sm-card" style={{ padding: '10px 12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                        <span style={{ fontSize: '0.66rem', fontWeight: 800, color: '#344E41' }}>
                          GUARDIAN SOS · {emergencyContacts[0].name}
                        </span>
                        <button
                          onClick={() => setIsContactModalOpen(true)}
                          style={{ background: 'none', border: 'none', color: '#588157', fontSize: '0.64rem', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Manage →
                        </button>
                      </div>
                      <button
                        onClick={() => handleDispatchUnifiedAlert(emergencyContacts[0])}
                        style={{
                          width: '100%',
                          background: dispatchedContactIds[emergencyContacts[0].id] ? '#588157' : '#FF6F59',
                          color: '#FFFFFF',
                          border: 'none',
                          borderRadius: '10px',
                          padding: '8px',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px'
                        }}
                      >
                        <Zap size={13} />
                        <span>{dispatchedContactIds[emergencyContacts[0].id] ? 'Sent via WhatsApp & SMS' : 'Send 1-Tap SOS'}</span>
                      </button>
                    </div>
                  )}

                  <button
                    onClick={() => setActiveScreen('confirm')}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#588157',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      padding: '4px'
                    }}
                  >
                    Review structured details →
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 12px', background: '#FFFFFF', borderTop: '1px solid rgba(31,40,35,0.08)' }}>
                  <button
                    onClick={handleToggleVoiceInput}
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: '50%',
                      background: isVoiceListening ? '#FF6F59' : '#EDF3F1',
                      color: isVoiceListening ? '#FFFFFF' : '#344E41',
                      border: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0
                    }}
                  >
                    <Mic size={15} />
                  </button>
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder={isVoiceListening ? 'Listening...' : 'Type a silent message...'}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSendChatMessage();
                      }
                    }}
                    style={{
                      flex: 1,
                      border: '1px solid rgba(31,40,35,0.14)',
                      borderRadius: '999px',
                      padding: '8px 13px',
                      fontSize: '0.75rem',
                      outline: 'none',
                      background: '#FCFBF7',
                      color: '#222925'
                    }}
                  />
                  <button
                    onClick={handleSendChatMessage}
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: '50%',
                      background: '#588157',
                      color: '#FFFFFF',
                      border: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0
                    }}
                  >
                    <Send size={14} />
                  </button>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* SCREEN 4: CONFIRMATION ("Is this right?")                */}
            {/* ======================================================== */}
            {activeScreen === 'confirm' && (
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#FCFBF7' }}>
                <div className="sm-phone-topbar" style={{ background: '#FFFFFF', borderBottom: '1px solid rgba(31,40,35,0.08)', paddingBottom: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button onClick={() => setActiveScreen('chat')} className="sm-icon-btn">
                      <ArrowLeft size={15} />
                    </button>
                    <span style={{ fontSize: '0.84rem', fontWeight: 800 }}>Review Details</span>
                  </div>
                  <button
                    onClick={handleQuickExit}
                    style={{ background: '#FFF0ED', border: 'none', color: '#B53523', borderRadius: '999px', padding: '4px 10px', fontSize: '0.66rem', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Quick exit
                  </button>
                </div>

                <div className="sm-phone-scroll" style={{ paddingTop: '12px' }}>
                  <div>
                    <h2 style={{ fontSize: '1.15rem', fontWeight: 800, margin: 0 }}>Is this right?</h2>
                    <p style={{ fontSize: '0.72rem', color: '#5C6560', margin: '3px 0 0' }}>
                      Structured summary understood from your words.
                    </p>
                  </div>

                  {dynamicEvidence.length > 0 ? (
                    dynamicEvidence.map((evItem, idx) => (
                      <div key={idx} className="sm-card" style={{ padding: '11px 13px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div style={{ width: 24, height: 24, borderRadius: '50%', background: '#EDF3F1', color: '#588157', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Check size={13} />
                          </div>
                          <div>
                            <div style={{ fontSize: '0.76rem', fontWeight: 700 }}>{evItem.label}</div>
                            <div style={{ fontSize: '0.68rem', color: '#5C6560', fontStyle: 'italic' }}>"{evItem.quoteHinglish}"</div>
                          </div>
                        </div>
                        <span style={{ fontSize: '0.64rem', color: '#588157', fontWeight: 700 }}>Verified</span>
                      </div>
                    ))
                  ) : (
                    <div className="sm-card" style={{ padding: '14px', fontSize: '0.74rem', color: '#5C6560', textAlign: 'center' }}>
                      {transcript ? <HighlightedEmergencyText text={transcript} /> : 'No statements recorded yet.'}
                    </div>
                  )}

                  <div className="sm-card" style={{ padding: '13px', background: '#F7EFE9', borderColor: 'rgba(217,130,43,0.2)' }}>
                    <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#7A4B2A', marginBottom: '4px' }}>
                      Area or landmark (if safe)
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        type="text"
                        value={landmarkInput}
                        onChange={(e) => setLandmarkInput(e.target.value)}
                        placeholder="e.g. mandir ke paas, Gali 4"
                        style={{
                          flex: 1,
                          background: '#FFFFFF',
                          border: '1px solid rgba(31,40,35,0.12)',
                          borderRadius: '10px',
                          padding: '7px 10px',
                          fontSize: '0.74rem',
                          outline: 'none'
                        }}
                      />
                      <button
                        onClick={() => {
                          if (landmarkInput.trim() && onManualLandmarkEntered) {
                            onManualLandmarkEntered(landmarkInput.trim());
                            setHardwareTriggerToast(`Landmark "${landmarkInput.trim()}" sent`);
                            setTimeout(() => setHardwareTriggerToast(null), 3000);
                          }
                        }}
                        style={{
                          background: '#588157',
                          color: '#FFFFFF',
                          border: 'none',
                          borderRadius: '10px',
                          padding: '7px 13px',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        Send
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <button
                      onClick={() => setActiveScreen('case')}
                      style={{
                        background: '#588157',
                        color: '#FFFFFF',
                        border: 'none',
                        padding: '11px',
                        borderRadius: '12px',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      Haan, sahi hai
                    </button>
                    <button
                      onClick={() => setActiveScreen('chat')}
                      style={{
                        background: '#FFFFFF',
                        color: '#222925',
                        border: '1px solid rgba(31,40,35,0.14)',
                        padding: '11px',
                        borderRadius: '12px',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      Edit in Chat
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* SCREEN 5: ACTIVITY / CASE STATUS                         */}
            {/* ======================================================== */}
            {activeScreen === 'case' && (
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#FCFBF7' }}>
                <div className="sm-phone-topbar" style={{ paddingBottom: '8px' }}>
                  <div className="sm-brand-lockup">
                    <SaathiShieldLogo size={24} />
                    <span className="sm-brand-name">Activity</span>
                  </div>
                  <button
                    onClick={() => setIsHelpModalOpen(true)}
                    style={{
                      background: '#FFF0ED',
                      border: '1px solid rgba(234,77,67,0.25)',
                      color: '#B53523',
                      borderRadius: '999px',
                      padding: '4px 10px',
                      fontSize: '0.66rem',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      cursor: 'pointer'
                    }}
                  >
                    <ShieldAlert size={12} />
                    <span>112 Offline Help</span>
                  </button>
                </div>

                <div className="sm-phone-scroll">
                  <div className="sm-card" style={{ background: '#EDF3F1', borderColor: 'rgba(74,107,93,0.2)', padding: '14px' }}>
                    <div style={{ fontSize: '0.64rem', fontWeight: 800, color: '#344E41', letterSpacing: '0.05em' }}>
                      CASE REFERENCE
                    </div>
                    <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#222925', marginTop: '2px' }}>
                      {activeReport?.id || 'SA-2026-1187'}
                    </div>
                    <div style={{ fontSize: '0.68rem', color: '#5C6560', marginTop: '4px', lineHeight: 1.35 }}>
                      If your call drops, dial 181 and quote this reference. Your details stay preserved.
                    </div>
                  </div>

                  <div className="sm-card" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div style={{ fontSize: '0.66rem', fontWeight: 800, color: '#5C6560', letterSpacing: '0.05em' }}>
                        HONEST STATUS &amp; LIFECYCLE
                      </div>
                      {(() => {
                        const st = activeReport?.lifecycleState || 'draft';
                        const badge = LIFECYCLE_LABELS[st];
                        return (
                          <span style={{ fontSize: '0.62rem', fontWeight: 700, padding: '2px 8px', borderRadius: '6px', background: badge.bg, color: badge.color }}>
                            {badge.label}
                          </span>
                        );
                      })()}
                    </div>
                    {[
                      {
                        label: 'Report created locally',
                        sub: activeReport?.id || 'No active report yet',
                        done: Boolean(activeReport?.id)
                      },
                      {
                        label: 'Submitted to helpline room',
                        sub:
                          !isOnline || activeReport?.lifecycleState === 'queued_locally'
                            ? 'Queued locally — will send when online'
                            : activeReport?.lifecycleState === 'failed'
                            ? 'Transmission failed — use Retry or 112 SMS'
                            : activeReport?.lifecycleState === 'draft'
                            ? 'Not submitted yet'
                            : 'Sent via sync channel',
                        done: Boolean(activeReport && !['draft', 'queued_locally', 'failed'].includes(activeReport.lifecycleState))
                      },
                      {
                        label: 'Operator acknowledged',
                        sub: hasAcknowledged
                          ? `Acknowledged${activeReport?.operatorAssignment?.operatorName ? ` by ${activeReport.operatorAssignment.operatorName}` : ''}`
                          : 'Awaiting operator acknowledgment',
                        done: hasAcknowledged
                      },
                      {
                        label: 'Location sharing',
                        sub: effectiveAreaShared ? (extractedLocation || 'Live GPS active') : 'Not shared yet',
                        done: effectiveAreaShared
                      },
                      {
                        label: 'Police 112 dispatch',
                        sub:
                          agencies?.police?.status === 'DISPATCHED'
                            ? `Confirmed dispatched${agencies.police.eta ? ` (ETA ${agencies.police.eta})` : ''}`
                            : agencies?.police?.status === 'ACKNOWLEDGED'
                            ? 'Agency acknowledged'
                            : agencies?.police?.status === 'REQUESTED'
                            ? 'Dispatch requested — awaiting confirmation'
                            : 'Not requested',
                        done: agencies?.police?.status === 'DISPATCHED'
                      }
                    ].map((step, idx) => (
                      <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
                          <div
                            style={{
                              width: 18,
                              height: 18,
                              borderRadius: '50%',
                              background: step.done ? '#588157' : '#FFFFFF',
                              border: step.done ? 'none' : '1.5px dashed #7B8580',
                              color: '#FFFFFF',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '0.6rem',
                              flexShrink: 0
                            }}
                          >
                            {step.done ? '✓' : ''}
                          </div>
                          <div>
                            <div style={{ fontSize: '0.74rem', fontWeight: 600, color: '#222925' }}>{step.label}</div>
                            <div style={{ fontSize: '0.63rem', color: '#5C6560' }}>{step.sub}</div>
                          </div>
                        </div>
                      </div>
                    ))}
                    {(activeReport?.lifecycleState === 'failed' || activeReport?.lifecycleState === 'queued_locally') && onRetryReport && (
                      <button
                        type="button"
                        onClick={onRetryReport}
                        className="saathi-btn saathi-btn-primary"
                        style={{ width: '100%', padding: '7px 10px', fontSize: '0.72rem' }}
                      >
                        Retry Transmission
                      </button>
                    )}
                  </div>

                  {allReports.length > 0 && (
                    <div className="sm-card" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ fontSize: '0.66rem', fontWeight: 800, color: '#5C6560', letterSpacing: '0.05em' }}>
                        INCIDENT HISTORY ({allReports.length})
                      </div>
                      {allReports.slice(0, 6).map((rep) => {
                        const st = LIFECYCLE_LABELS[rep.lifecycleState] || LIFECYCLE_LABELS.draft;
                        return (
                          <div
                            key={rep.id}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '8px',
                              padding: '8px 10px',
                              background: '#FCFBF7',
                              border: '1px solid rgba(34,41,37,0.08)',
                              borderRadius: '8px'
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#222925' }}>{rep.id}</div>
                              <div style={{ fontSize: '0.62rem', color: '#5C6560', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {new Date(rep.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                              </div>
                            </div>
                            <span style={{ fontSize: '0.6rem', fontWeight: 700, padding: '2px 7px', borderRadius: '6px', background: st.bg, color: st.color, flexShrink: 0 }}>
                              {st.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="sm-card" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ fontSize: '0.66rem', fontWeight: 800, color: '#5C6560', letterSpacing: '0.05em' }}>
                      HOW CAN WE REACH YOU SAFELY?
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.74rem', fontWeight: 600 }}>Call you back</span>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        <button
                          onClick={() => setCallbackSafe(true)}
                          style={{
                            borderRadius: '999px',
                            border: 'none',
                            padding: '4px 10px',
                            fontSize: '0.66rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: callbackSafe ? '#EDF3F1' : '#FCFBF7',
                            color: callbackSafe ? '#344E41' : '#7B8580'
                          }}
                        >
                          Safe
                        </button>
                        <button
                          onClick={() => setCallbackSafe(false)}
                          style={{
                            borderRadius: '999px',
                            border: 'none',
                            padding: '4px 10px',
                            fontSize: '0.66rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: !callbackSafe ? '#FFF0ED' : '#FCFBF7',
                            color: !callbackSafe ? '#B53523' : '#7B8580'
                          }}
                        >
                          Not safe
                        </button>
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.74rem', fontWeight: 600 }}>Silent SMS updates</span>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        <button
                          onClick={() => setSmsSafe(true)}
                          style={{
                            borderRadius: '999px',
                            border: 'none',
                            padding: '4px 10px',
                            fontSize: '0.66rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: smsSafe ? '#EDF3F1' : '#FCFBF7',
                            color: smsSafe ? '#344E41' : '#7B8580'
                          }}
                        >
                          Safe
                        </button>
                        <button
                          onClick={() => setSmsSafe(false)}
                          style={{
                            borderRadius: '999px',
                            border: 'none',
                            padding: '4px 10px',
                            fontSize: '0.66rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: !smsSafe ? '#FFF0ED' : '#FCFBF7',
                            color: !smsSafe ? '#B53523' : '#7B8580'
                          }}
                        >
                          Not safe
                        </button>
                      </div>
                    </div>
                  </div>

                  {emergencyContacts[0] && (
                    <div className="sm-card" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.72rem', fontWeight: 700 }}>
                          <Users size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                          {emergencyContacts[0].name}
                        </span>
                        <button
                          onClick={() => setIsContactModalOpen(true)}
                          style={{ background: 'none', border: 'none', color: '#588157', fontSize: '0.66rem', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Contacts ({emergencyContacts.length})
                        </button>
                      </div>
                      <button
                        onClick={() => handleDispatchUnifiedAlert(emergencyContacts[0])}
                        style={{
                          background: '#588157',
                          color: '#FFFFFF',
                          border: 'none',
                          borderRadius: '10px',
                          padding: '8px',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        Send Live Status (WhatsApp + SMS)
                      </button>
                      {dispatchedContactIds[emergencyContacts[0].id] && (
                        <button
                          onClick={async () => {
                            const msg = emergencyContactService.buildEmergencyAlertMessage(activeReport || ({ id: 'INC-SOS-181' } as any), emergencyContacts[0].name);
                            await emergencyContactService.copyToClipboard(msg);
                            setCopiedAlert(true);
                            setTimeout(() => setCopiedAlert(false), 3000);
                          }}
                          style={{
                            background: '#FCFBF7',
                            color: '#222925',
                            border: '1px solid rgba(31,40,35,0.12)',
                            borderRadius: '10px',
                            padding: '6px',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '4px'
                          }}
                        >
                          <Copy size={11} />
                          <span>{copiedAlert ? 'Copied Alert Text' : 'Copy Full Alert Text'}</span>
                        </button>
                      )}
                    </div>
                  )}

                  <div className="sm-card" style={{ padding: '10px' }}>
                    <div style={{ fontSize: '0.66rem', fontWeight: 800, color: '#5C6560', marginBottom: '6px' }}>
                      LIVE TELEMETRY MAP
                    </div>
                    <div style={{ height: '120px', borderRadius: '10px', overflow: 'hidden' }}>
                      <TacticalEmergencyMap
                        callerCoords={callerCoords}
                        locationAddress={extractedLocation || 'Locating...'}
                        nearbyServices={nearbyServices}
                        policeDispatched={hasPoliceDispatched}
                        medicalDispatched={agencies?.medical?.status === 'DISPATCHED'}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* SCREEN 6: SETTINGS & SAFETY CONTROLS                     */}
            {/* ======================================================== */}
            {activeScreen === 'settings' && (
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#FCFBF7' }}>
                <div className="sm-phone-topbar" style={{ paddingBottom: '8px' }}>
                  <div className="sm-brand-lockup">
                    <SaathiShieldLogo size={24} />
                    <span className="sm-brand-name">Settings</span>
                  </div>
                </div>

                <div className="sm-phone-scroll">
                  <div className="sm-card" style={{ padding: '14px' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#5C6560', marginBottom: '8px' }}>
                      SPEECH &amp; TRIAGE LANGUAGE
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                      {(['Hinglish', 'Hindi', 'English'] as const).map((lang) => (
                        <button
                          key={lang}
                          onClick={() => setSelectedLanguage(lang)}
                          style={{
                            borderRadius: '10px',
                            border: selectedLanguage === lang ? 'none' : '1px solid rgba(31,40,35,0.1)',
                            background: selectedLanguage === lang ? '#588157' : '#FCFBF7',
                            color: selectedLanguage === lang ? '#FFFFFF' : '#222925',
                            padding: '8px 6px',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          {lang === 'Hindi' ? 'हिंदी' : lang}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="sm-card" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#5C6560' }}>
                      DISCREET SAFETY TRIGGERS
                    </div>
                    <div style={{ fontSize: '0.72rem', color: '#222925', lineHeight: 1.45 }}>
                      {isBgTriggerEnabled === true
                        ? 'Android Accessibility Volume Up + Down background trigger is active.'
                        : isBgTriggerEnabled === false
                        ? 'Android Accessibility service is installed but disabled. Enable it to allow background volume-key triggering.'
                        : 'Browser mode: background hardware keys cannot be intercepted by web JS. In-app desktop shortcut: press V twice or ↑+↓ together.'}
                    </div>
                    <div style={{ fontSize: '0.68rem', color: '#5C6560', background: '#FCFBF7', border: '1px solid rgba(34,41,37,0.08)', borderRadius: '8px', padding: '8px 10px' }}>
                      <strong>Calculator Disguise re-entry:</strong> Enter <code>181</code> and press <code>=</code>, hold <code>=</code> for 1.5s, or triple-tap the calculator display.
                    </div>
                    {isBgTriggerEnabled === false && (
                      <button
                        onClick={handleOpenAccessibilitySettings}
                        style={{
                          background: '#588157',
                          color: '#FFFFFF',
                          border: 'none',
                          borderRadius: '10px',
                          padding: '8px',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        Enable Android Background Trigger
                      </button>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <button
                        onClick={() => {
                          const existing = localStorage.getItem('saathi_safe_word') || '';
                          const code = prompt('Save a personal safe word reminder (stored locally on this device only):', existing);
                          if (code !== null && code.trim()) {
                            localStorage.setItem('saathi_safe_word', code.trim());
                            alert(`Saved "${code.trim()}" as your local safe-word preference. Note: automated covert dispatch requires operator/backend matching.`);
                          }
                        }}
                        style={{
                          background: '#EDF3F1',
                          color: '#344E41',
                          border: 'none',
                          borderRadius: '10px',
                          padding: '9px',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        Set Safe Word
                      </button>
                      <button
                        onClick={handleQuickExit}
                        style={{
                          background: '#FFF0ED',
                          color: '#B53523',
                          border: 'none',
                          borderRadius: '10px',
                          padding: '9px',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '5px'
                        }}
                      >
                        <LogOut size={13} />
                        <span>Quick Exit</span>
                      </button>
                    </div>
                  </div>

                  <div className="sm-card" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <button
                      onClick={() => setIsContactModalOpen(true)}
                      style={{
                        background: '#FCFBF7',
                        border: '1px solid rgba(31,40,35,0.1)',
                        borderRadius: '10px',
                        padding: '9px 12px',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        cursor: 'pointer',
                        color: '#222925'
                      }}
                    >
                      <span>Manage Emergency Contacts</span>
                      <span>{emergencyContacts.length} →</span>
                    </button>

                    <button
                      onClick={() => setIsHelpModalOpen(true)}
                      style={{
                        background: '#FCFBF7',
                        border: '1px solid rgba(31,40,35,0.1)',
                        borderRadius: '10px',
                        padding: '9px 12px',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        cursor: 'pointer',
                        color: '#B53523'
                      }}
                    >
                      <span>112 Offline Helpline &amp; SMS Fallback</span>
                      <span>Open →</span>
                    </button>

                    <button
                      onClick={handleStartNewSessionClick}
                      style={{
                        background: '#FCFBF7',
                        border: '1px solid rgba(31,40,35,0.1)',
                        borderRadius: '10px',
                        padding: '9px 12px',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        cursor: 'pointer',
                        color: '#5C6560'
                      }}
                    >
                      <RotateCcw size={13} />
                      <span>Start Fresh Session</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Persistent 3-Tab Citizen Bottom Navigation */}
            {(activeScreen === 'landing' || activeScreen === 'case' || activeScreen === 'settings') && (
              <nav className="sm-phone-bottom-nav">
                <button
                  type="button"
                  onClick={() => setActiveScreen('landing')}
                  className={`sm-bottom-tab ${activeScreen === 'landing' ? 'active' : ''}`}
                >
                  <Home size={18} />
                  <span>Home</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveScreen('case')}
                  className={`sm-bottom-tab ${activeScreen === 'case' ? 'active' : ''}`}
                >
                  <Clock size={18} />
                  <span>Activity</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveScreen('settings')}
                  className={`sm-bottom-tab ${activeScreen === 'settings' ? 'active' : ''}`}
                >
                  <Settings size={18} />
                  <span>Settings</span>
                </button>
              </nav>
            )}
          </div>

          <div className="smartphone-home-bar">
            <div className="home-swipe-indicator" />
          </div>
        </div>
      </div>

      <EmergencyContactModal
        isOpen={isContactModalOpen}
        onClose={() => setIsContactModalOpen(false)}
        activeReport={activeReport}
        onAlertDispatched={(_contact, channel) => {
          setHardwareTriggerToast(`Emergency alert dispatched to ${_contact.name} via ${channel.toUpperCase()}`);
          setTimeout(() => setHardwareTriggerToast(null), 4000);
        }}
      />

      <EmergencyHelpModal
        isOpen={isHelpModalOpen}
        onClose={() => setIsHelpModalOpen(false)}
        currentSituation={transcript || activeReport?.callerText || 'Immediate safety assistance required'}
        currentLocation={extractedLocation || 'Paschim Vihar, New Delhi'}
      />
    </div>
  );
};
