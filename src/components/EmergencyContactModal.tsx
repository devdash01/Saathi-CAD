import React, { useState, useEffect } from 'react';
import {
  Users,
  UserPlus,
  AlertTriangle,
  X,
  Trash2,
  CheckCircle,
  Copy,
  Clock,
  Sparkles,
  Zap,
  Shield
} from 'lucide-react';
import {
  emergencyContactService
} from '../services/emergencyContactService';
import type { EmergencyContact, ContactRelationship, ContactNotificationLog } from '../types';
import type { EmergencyReport } from '../types/report';

interface EmergencyContactModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeReport?: EmergencyReport;
  onAlertDispatched?: (contact: EmergencyContact, channel: 'whatsapp' | 'sms') => void;
}

const RELATIONSHIPS: ContactRelationship[] = [
  'Parent',
  'Spouse',
  'Sibling',
  'Child',
  'Friend',
  'Relative',
  'Guardian',
  'Colleague',
  'Other'
];

export const EmergencyContactModal: React.FC<EmergencyContactModalProps> = ({
  isOpen,
  onClose,
  activeReport,
  onAlertDispatched
}) => {
  const [contacts, setContacts] = useState<EmergencyContact[]>(() => emergencyContactService.getContacts());
  const [logs, setLogs] = useState<ContactNotificationLog[]>(() => emergencyContactService.getLogs());
  const [activeTab, setActiveTab] = useState<'list' | 'add' | 'preview' | 'logs'>('list');

  // Form State for Adding / Editing
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formRel, setFormRel] = useState<ContactRelationship>('Sibling');
  const [formNotifyWhatsapp, setFormNotifyWhatsapp] = useState(true);
  const [formNotifySms, setFormNotifySms] = useState(true);
  const [formIsPrimary, setFormIsPrimary] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Copy indicator for live preview
  const [copiedPreview, setCopiedPreview] = useState(false);

  // Subscribe to changes in contacts and logs
  useEffect(() => {
    const unsub = emergencyContactService.subscribe((updated) => {
      setContacts(updated);
      setLogs(emergencyContactService.getLogs());
    });
    return unsub;
  }, []);

  if (!isOpen) return null;

  const primaryContact = contacts.find((c) => c.isPrimary) || contacts[0];

  const handleSaveContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      setFormError('Please enter the contact\'s full name.');
      return;
    }
    const digitsOnly = formPhone.replace(/\D/g, '');
    if (digitsOnly.length < 10) {
      setFormError('Please enter a valid 10-digit mobile phone number.');
      return;
    }

    if (editingContactId) {
      const existing = contacts.find((c) => c.id === editingContactId);
      if (existing) {
        emergencyContactService.updateContact({
          ...existing,
          name: formName.trim(),
          phone: formPhone.trim(),
          relationship: formRel,
          notifyWhatsapp: formNotifyWhatsapp,
          notifySms: formNotifySms,
          isPrimary: formIsPrimary
        });
      }
    } else {
      emergencyContactService.addContact({
        name: formName.trim(),
        phone: formPhone.trim(),
        relationship: formRel,
        notifyWhatsapp: formNotifyWhatsapp,
        notifySms: formNotifySms,
        isPrimary: formIsPrimary
      });
    }

    // Reset form
    setEditingContactId(null);
    setFormName('');
    setFormPhone('');
    setFormRel('Sibling');
    setFormNotifyWhatsapp(true);
    setFormNotifySms(true);
    setFormIsPrimary(false);
    setFormError(null);
    setActiveTab('list');
  };

  const handleEditContact = (contact: EmergencyContact) => {
    setEditingContactId(contact.id);
    setFormName(contact.name);
    setFormPhone(contact.phone);
    setFormRel(contact.relationship);
    setFormNotifyWhatsapp(contact.notifyWhatsapp);
    setFormNotifySms(contact.notifySms);
    setFormIsPrimary(Boolean(contact.isPrimary));
    setFormError(null);
    setActiveTab('add');
  };

  const handleSetPrimary = (contact: EmergencyContact) => {
    emergencyContactService.updateContact({ ...contact, isPrimary: true });
  };

  const handleDeleteContact = (id: string, name: string) => {
    if (window.confirm(`Remove ${name} from your trusted emergency contacts?`)) {
      emergencyContactService.deleteContact(id);
    }
  };

  const handleDispatchUnifiedAlert = (contact: EmergencyContact) => {
    const targetReport = activeReport || sampleReportForPreview;
    const res = emergencyContactService.dispatchUnifiedAlert(contact, targetReport);
    if (onAlertDispatched) {
      onAlertDispatched(contact, 'whatsapp');
      onAlertDispatched(contact, 'sms');
    }
    setLogs(emergencyContactService.getLogs());
    if (res.success) {
      setActiveTab('logs');
    }
  };

  const sampleReportForPreview: EmergencyReport = activeReport || {
    id: 'SA-2026-1187',
    idempotencyKey: 'idemp-sample',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    lifecycleState: 'submitted',
    statusMessage: 'Live emergency triage active.',
    callerText: 'Mujhe madad chahiye, ghar ke bahar 2 log peecha kar rahe hain.',
    location: {
      address: 'Paschim Vihar, New Delhi',
      coords: [28.6692, 77.1068],
      accuracyMeters: 15,
      isLiveStreaming: true,
      source: 'live_gps',
      lastUpdated: new Date().toISOString()
    },
    triage: {
      urgencyLevel: 'CRITICAL',
      threats: ['Immediate physical threat', 'Stalking at residence'],
      injuries: ['No overt physical trauma'],
      location: {
        raw: 'Paschim Vihar',
        detectedAddress: 'Paschim Vihar, New Delhi',
        confidence: 0.95,
        ambiguityScore: 5,
        landmarks: ['Near Metro Gate 2']
      },
      childrenAtRisk: { detected: false, details: 'None' },
      callerConstraints: { canSpeakFreely: false, whispering: true, silenceLikely: false, backgroundThreatPresent: true },
      missingDetails: [],
      evidenceLinks: []
    },
    safetyFloor: {
      active: true,
      ruleId: 'SF-01',
      ruleName: 'Perpetrator Immediate Proximity',
      enforcedLevel: 'CRITICAL',
      originalAILevel: 'CRITICAL',
      rationale: 'Active stalking with physical threat',
      cannotOverrideDownward: false
    },
    aiConfidence: { score: 0.98, isUncertain: false, rationale: 'High clarity speech signal' },
    urgencyLevel: 'CRITICAL',
    agencies: {
      police: { recommended: true, unitType: 'PCR Van PV-12', priority: 'IMMEDIATE', status: 'REQUESTED', eta: '4m' },
      medical: { recommended: false, priority: 'NONE', status: 'NOT_REQUESTED' },
      shelter: { recommended: true, shelterName: 'Safe Haven OSC', availableBeds: 4, status: 'STANDBY' },
      legalAid: { recommended: false, counselorType: 'DLSA', status: 'NOT_REQUESTED' }
    },
    questions: [],
    auditTrail: [],
    retryCount: 0
  };

  const previewMessage = emergencyContactService.buildEmergencyAlertMessage(
    sampleReportForPreview,
    primaryContact?.name || 'Contact'
  );

  const handleCopyPreview = () => {
    navigator.clipboard?.writeText(previewMessage);
    setCopiedPreview(true);
    setTimeout(() => setCopiedPreview(false), 2000);
  };

  return (
    <div className="emergency-modal-backdrop" onClick={onClose}>
      <div
        className="emergency-contact-modal-sheet"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '490px', maxHeight: '92vh', display: 'flex', flexDirection: 'column' }}
      >
        {/* Modal Grabber Handle */}
        <div className="emergency-sheet-handle" style={{ background: '#D5D6C7' }} />

        {/* Modal Header */}
        <div className="emergency-modal-header" style={{ paddingBottom: '12px', borderBottom: '1px solid #E5E5DA', background: '#F4F1DE' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: '10px',
                background: '#588157',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#FFFFFF'
              }}
            >
              <Users size={19} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <h2 style={{ fontSize: '0.96rem', margin: 0, fontWeight: 700, color: '#26352D', letterSpacing: '-0.01em' }}>
                  Emergency Contacts
                </h2>
                <span
                  style={{
                    background: '#E6EFEA',
                    color: '#344E41',
                    border: '1px solid rgba(88, 129, 87, 0.28)',
                    fontSize: '0.62rem',
                    fontWeight: 600,
                    padding: '2px 7px',
                    borderRadius: '6px'
                  }}
                >
                  WhatsApp &amp; SMS
                </span>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '0.72rem', color: '#737B73', fontWeight: 400 }}>
                Operator CAD details can be mirrored to your trusted circle
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="emergency-close-btn"
            title="Close"
            style={{ background: '#EEF0E7', border: '1px solid #E5E5DA', color: '#26352D' }}
          >
            <X size={17} color="#26352D" />
          </button>
        </div>

        {/* Active Emergency Banner if report is active */}
        {activeReport && (activeReport.callerText || activeReport.triage.threats.length > 0) && (
          <div
            style={{
              background: '#FCE9E4',
              border: '1px solid rgba(255, 111, 89, 0.45)',
              borderRadius: '10px',
              padding: '12px 14px',
              margin: '12px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <AlertTriangle size={15} color="#A62B19" />
                <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#A62B19', letterSpacing: '0.02em' }}>
                  ACTIVE DISTRESS REPORT · {activeReport.id || 'INC-181'}
                </span>
              </div>
              <span
                style={{
                  background: '#FF6F59',
                  color: '#FFFFFF',
                  fontSize: '0.62rem',
                  fontWeight: 700,
                  padding: '2px 7px',
                  borderRadius: '6px'
                }}
              >
                {activeReport.urgencyLevel}
              </span>
            </div>
            <div style={{ fontSize: '0.73rem', color: '#6E2316', lineHeight: 1.45, fontWeight: 400 }}>
              Tap below to open a prefilled alert with live location, transcript, and incident reference for{' '}
              <strong>{primaryContact?.name || 'Emergency Contact'}</strong>:
            </div>
            {primaryContact && (
              <button
                onClick={() => handleDispatchUnifiedAlert(primaryContact)}
                className="btn-unified-sos-dispatch"
                style={{ marginTop: '2px', padding: '10px 14px' }}
                title="Open Live GPS & incident summary in WhatsApp & SMS in 1 tap"
              >
                <Zap size={15} />
                <span>DISPATCH 1-TAP SOS (WHATSAPP + SMS)</span>
              </button>
            )}
          </div>
        )}

        {/* Tab Strip */}
        <div className="emergency-contact-tab-strip" style={{ margin: activeReport ? '0 16px 12px' : '12px 16px' }}>
          <button
            onClick={() => setActiveTab('list')}
            className={`emergency-contact-tab-btn ${activeTab === 'list' ? 'active' : ''}`}
          >
            <Users size={13} />
            <span>Contacts ({contacts.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('add')}
            className={`emergency-contact-tab-btn ${activeTab === 'add' ? 'active' : ''}`}
          >
            <UserPlus size={13} />
            <span>+ Add Contact</span>
          </button>
          <button
            onClick={() => setActiveTab('preview')}
            className={`emergency-contact-tab-btn ${activeTab === 'preview' ? 'active' : ''}`}
          >
            <Sparkles size={13} />
            <span>Alert Preview</span>
          </button>
          <button
            onClick={() => setActiveTab('logs')}
            className={`emergency-contact-tab-btn ${activeTab === 'logs' ? 'active' : ''}`}
          >
            <Clock size={13} />
            <span>History ({logs.length})</span>
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '0 16px 16px' }}>
          {/* TAB 1: CONTACTS LIST */}
          {activeTab === 'list' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {contacts.length === 0 ? (
                <div
                  style={{
                    padding: '24px 16px',
                    textAlign: 'center',
                    background: '#EEF0E7',
                    borderRadius: '10px',
                    border: '1px dashed #D5D6C7'
                  }}
                >
                  <Users size={30} color="#737B73" style={{ margin: '0 auto 8px' }} />
                  <div style={{ fontSize: '0.86rem', fontWeight: 600, color: '#26352D' }}>
                    No Emergency Contacts Added Yet
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#737B73', maxWidth: '300px', margin: '4px auto 12px' }}>
                    Add trusted family or friends who should be alerted via WhatsApp and SMS during an emergency.
                  </div>
                  <button
                    onClick={() => setActiveTab('add')}
                    style={{
                      background: '#588157',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: '8px',
                      padding: '8px 16px',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    + Add First Emergency Contact
                  </button>
                </div>
              ) : (
                contacts.map((contact) => (
                  <div
                    key={contact.id}
                    style={{
                      background: '#FFFFFF',
                      border: contact.isPrimary ? '1.5px solid #588157' : '1px solid #E5E5DA',
                      borderRadius: '10px',
                      padding: '12px 14px',
                      boxShadow: '0 1px 3px rgba(38,53,45,0.04)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: '50%',
                            background: contact.isPrimary ? '#E6EFEA' : '#EEF0E7',
                            color: contact.isPrimary ? '#344E41' : '#26352D',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 700,
                            fontSize: '0.85rem'
                          }}
                        >
                          {contact.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '0.86rem', fontWeight: 600, color: '#26352D' }}>
                              {contact.name}
                            </span>
                            {contact.isPrimary && (
                              <span
                                style={{
                                  background: '#588157',
                                  color: '#FFFFFF',
                                  fontSize: '0.58rem',
                                  fontWeight: 700,
                                  padding: '1px 6px',
                                  borderRadius: '5px'
                                }}
                              >
                                PRIMARY
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: '#737B73', display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
                            <span>{contact.relationship}</span>
                            <span>•</span>
                            <span style={{ fontWeight: 500, color: '#26352D', fontVariantNumeric: 'tabular-nums' }}>{contact.phone}</span>
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        {!contact.isPrimary && (
                          <button
                            type="button"
                            onClick={() => handleSetPrimary(contact)}
                            title="Set as primary contact"
                            style={{
                              background: '#EEF0E7',
                              border: '1px solid #E5E5DA',
                              borderRadius: '6px',
                              color: '#344E41',
                              fontSize: '0.62rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                              padding: '3px 7px'
                            }}
                          >
                            Set Primary
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleEditContact(contact)}
                          title="Edit contact"
                          style={{
                            background: '#EEF0E7',
                            border: '1px solid #E5E5DA',
                            borderRadius: '6px',
                            color: '#26352D',
                            fontSize: '0.62rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                            padding: '3px 7px'
                          }}
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => handleDeleteContact(contact.id, contact.name)}
                          title="Remove contact"
                          style={{
                            background: 'none',
                            border: 'none',
                            color: '#737B73',
                            cursor: 'pointer',
                            padding: '4px'
                          }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    {/* Channels & Direct Action Buttons */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '8px', borderTop: '1px solid #EEF0E7' }}>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        {contact.notifyWhatsapp && (
                          <span
                            style={{
                              background: '#E6EFEA',
                              color: '#344E41',
                              fontSize: '0.62rem',
                              fontWeight: 600,
                              padding: '2px 7px',
                              borderRadius: '5px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '3px'
                            }}
                          >
                            WhatsApp ✓
                          </span>
                        )}
                        {contact.notifySms && (
                          <span
                            style={{
                              background: '#E8EDE7',
                              color: '#2F5246',
                              fontSize: '0.62rem',
                              fontWeight: 600,
                              padding: '2px 7px',
                              borderRadius: '5px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '3px'
                            }}
                          >
                            SMS ✓
                          </span>
                        )}
                      </div>

                      <div>
                        <button
                          onClick={() => handleDispatchUnifiedAlert(contact)}
                          className="btn-unified-sos-dispatch"
                          style={{
                            padding: '6px 12px',
                            fontSize: '0.72rem',
                            width: 'auto'
                          }}
                          title="Send emergency details to both WhatsApp and SMS together in 1 tap"
                        >
                          <Zap size={12} />
                          <span>1-Tap SOS (WhatsApp + SMS)</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}

              <button
                onClick={() => setActiveTab('add')}
                style={{
                  background: '#EEF0E7',
                  border: '1px dashed #A3C4BC',
                  borderRadius: '10px',
                  padding: '10px',
                  color: '#344E41',
                  fontSize: '0.76rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  marginTop: '4px'
                }}
              >
                <UserPlus size={14} />
                <span>+ Add Another Emergency Contact</span>
              </button>
            </div>
          )}

          {/* TAB 2: ADD CONTACT FORM */}
          {activeTab === 'add' && (
            <form onSubmit={handleSaveContact} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {formError && (
                <div
                  style={{
                    background: '#FCE9E4',
                    border: '1px solid rgba(255, 111, 89, 0.4)',
                    borderRadius: '8px',
                    padding: '8px 12px',
                    color: '#A62B19',
                    fontSize: '0.72rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <AlertTriangle size={14} />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: 600, color: '#26352D', display: 'block', marginBottom: '4px' }}>
                  Full Name *
                </label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Rahul Sharma"
                  required
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '0.8rem',
                    outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: 600, color: '#26352D', display: 'block', marginBottom: '4px' }}>
                  Mobile Phone Number *
                </label>
                <input
                  type="tel"
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="e.g. +91 98765 43210 or 9876543210"
                  required
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '0.8rem',
                    outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
                <span style={{ fontSize: '0.64rem', color: '#64748b', marginTop: '2px', display: 'block' }}>
                  Indian 10-digit mobile numbers are automatically formatted with +91 country prefix.
                </span>
              </div>

              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: 600, color: '#26352D', display: 'block', marginBottom: '4px' }}>
                  Relationship
                </label>
                <select
                  value={formRel}
                  onChange={(e) => setFormRel(e.target.value as ContactRelationship)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '0.8rem',
                    outline: 'none',
                    background: '#ffffff',
                    boxSizing: 'border-box'
                  }}
                >
                  {RELATIONSHIPS.map((rel) => (
                    <option key={rel} value={rel}>
                      {rel}
                    </option>
                  ))}
                </select>
              </div>

              {/* Notification Channel Toggles */}
              <div style={{ background: '#EEF0E7', padding: '10px 12px', borderRadius: '8px', border: '1px solid #E5E5DA' }}>
                <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#26352D', marginBottom: '8px' }}>
                  AUTOMATIC DISPATCH CHANNELS
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.75rem', cursor: 'pointer', color: '#26352D' }}>
                    <input
                      type="checkbox"
                      checked={formNotifyWhatsapp}
                      onChange={(e) => setFormNotifyWhatsapp(e.target.checked)}
                      style={{ accentColor: '#588157' }}
                    />
                    <span>Notify via WhatsApp (Direct text with GPS Map Link)</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.75rem', cursor: 'pointer', color: '#26352D' }}>
                    <input
                      type="checkbox"
                      checked={formNotifySms}
                      onChange={(e) => setFormNotifySms(e.target.checked)}
                      style={{ accentColor: '#588157' }}
                    />
                    <span>Notify via Native SMS (Offline cellular text fallback)</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.75rem', cursor: 'pointer', marginTop: '2px', color: '#26352D' }}>
                    <input
                      type="checkbox"
                      checked={formIsPrimary}
                      onChange={(e) => setFormIsPrimary(e.target.checked)}
                      style={{ accentColor: '#588157' }}
                    />
                    <span style={{ fontWeight: 600 }}>Set as Primary Emergency Contact</span>
                  </label>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => {
                    setEditingContactId(null);
                    setActiveTab('list');
                  }}
                  style={{
                    background: '#FFFFFF',
                    border: '1px solid #D5D6C7',
                    borderRadius: '8px',
                    padding: '9px',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    color: '#26352D'
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{
                    background: '#588157',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '9px',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  {editingContactId ? 'Update Emergency Contact' : 'Save Emergency Contact'}
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: ALERT PREVIEW */}
          {activeTab === 'preview' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#26352D', letterSpacing: '0.03em' }}>
                  STRUCTURED SOS PAYLOAD SENT TO CONTACT
                </span>
                <button
                  onClick={handleCopyPreview}
                  style={{
                    background: copiedPreview ? '#E6EFEA' : '#EEF0E7',
                    color: copiedPreview ? '#344E41' : '#26352D',
                    border: '1px solid #D5D6C7',
                    borderRadius: '6px',
                    padding: '3px 8px',
                    fontSize: '0.64rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <Copy size={11} />
                  <span>{copiedPreview ? 'Copied!' : 'Copy Text'}</span>
                </button>
              </div>

              <div
                style={{
                  background: '#EEF0E7',
                  color: '#26352D',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  fontSize: '0.72rem',
                  fontFamily: 'var(--saathi-mono)',
                  whiteSpace: 'pre-wrap',
                  lineHeight: 1.5,
                  border: '1px solid #E5E5DA',
                  maxHeight: '260px',
                  overflowY: 'auto'
                }}
              >
                {previewMessage}
              </div>

              <div style={{ fontSize: '0.72rem', color: '#344E41', background: '#E6EFEA', padding: '10px 12px', borderRadius: '8px', border: '1px solid rgba(88,129,87,0.22)', display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                <Shield size={16} color="#588157" style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>
                  <strong>Shared emergency details</strong> include available GPS coordinates, map link, caller statement, incident reference, and current agency status.
                </span>
              </div>
            </div>
          )}

          {/* TAB 4: DISPATCH HISTORY LOGS */}
          {activeTab === 'logs' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {logs.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '24px 12px', color: '#64748b', fontSize: '0.76rem' }}>
                  No emergency alerts dispatched yet in this session.
                </div>
              ) : (
                logs.map((log) => (
                  <div
                    key={log.id}
                    style={{
                      background: '#FFFFFF',
                      border: '1px solid #E5E5DA',
                      borderRadius: '8px',
                      padding: '8px 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between'
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '0.76rem', fontWeight: 600, color: '#26352D' }}>
                          {log.contactName}
                        </span>
                        <span
                          style={{
                            background: log.channel === 'whatsapp' ? '#E6EFEA' : '#EEF0E7',
                            color: '#344E41',
                            fontSize: '0.58rem',
                            fontWeight: 700,
                            padding: '1px 6px',
                            borderRadius: '4px'
                          }}
                        >
                          {log.channel === 'whatsapp' ? 'WhatsApp' : 'SMS'}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.64rem', color: '#737B73', marginTop: '2px' }}>
                        {log.phone} • {new Date(log.sentAt).toLocaleTimeString()}
                      </div>
                    </div>
                    <span style={{ fontSize: '0.64rem', color: '#588157', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '3px' }}>
                      <CheckCircle size={12} />
                      <span>Opened</span>
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="emergency-modal-footer" style={{ borderTop: '1px solid #E5E5DA', background: '#FFFEFA', padding: '12px 16px' }}>
          <button onClick={onClose} className="emergency-return-btn">
            Done &amp; Return to SAATHI
          </button>
        </div>
      </div>
    </div>
  );
};
