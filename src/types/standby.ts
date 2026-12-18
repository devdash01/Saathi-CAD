export type StandbySessionState = 'ACTIVE' | 'CHECKED_IN' | 'ENDED' | 'MISSED';

export type StandbyDeliveryState =
  | 'NOT_QUEUED'
  | 'QUEUED'
  | 'ACCEPTED_BY_PROVIDER'
  | 'DELIVERY_CONFIRMED'
  | 'DELIVERY_FAILED'
  | 'ACKNOWLEDGED_BY_CONTACT';

export type StandbyDeliveryMode = 'live' | 'simulated';

export type StandbyChannel = 'sms' | 'whatsapp' | 'email' | 'simulated_inbox';

export interface StandbyContact {
  id: string;
  displayName: string;
  channel: StandbyChannel;
  destinationMasked: string;
  isVerified: boolean;
  isDemoAllowlisted: boolean;
  verifiedAtUtc?: string | null;
}

export interface StandbyNextStepPreset {
  code: string;
  label: string;
  text: string;
}

export interface StandbyLocationSnapshot {
  lat: number;
  lon: number;
  accuracyMeters: number | null;
  label: string | null;
  capturedAtUtc: string;
}

export interface StandbySession {
  id: string;
  state: StandbySessionState;
  deadlineUtc: string;
  createdAtUtc: string;
  updatedAtUtc: string;
  resolvedAtUtc: string | null;
  contact: {
    id: string;
    displayName: string;
    channel: StandbyChannel;
    destinationMasked: string;
  };
  consent: {
    allowCallback: boolean;
    nextStepCode: string;
    nextStepText: string;
    shareLocation: boolean;
    locationSnapshot: StandbyLocationSnapshot | null;
  };
  delivery: {
    state: StandbyDeliveryState;
    channel: StandbyChannel;
    mode: StandbyDeliveryMode;
    providerAcceptedAtUtc?: string | null;
    error?: string | null;
    acknowledgedAtUtc: string | null;
    acknowledgmentCount: number;
  };
  recipientTokenExpiresAtUtc: string | null;
  purgedAtUtc: string | null;
}

export interface StandbyBootstrap {
  serverTimeUtc: string;
  demoMode: boolean;
  deliveryMode: StandbyDeliveryMode;
  deliveryReason: string;
  availableChannels?: {
    sms: boolean;
    whatsapp: boolean;
    email: boolean;
  };
  schedulerConfigured: boolean;
  workerIntervalMs: number;
  minDeadlineSeconds: number;
  maxDeadlineHours: number;
  tokenTtlHours: number;
  retentionDays: number;
  presets: StandbyNextStepPreset[];
  contacts: StandbyContact[];
  session: StandbySession | null;
  history: StandbySession[];
}

export interface StandbyRecipientView {
  sessionId: string;
  headline: string;
  missedAtUtc: string;
  allowCallback: boolean;
  callbackInstruction: string;
  nextStepText: string;
  shareLocation: boolean;
  locationSnapshot: StandbyLocationSnapshot | null;
  deliveryMode: StandbyDeliveryMode;
  acknowledged: boolean;
  acknowledgedAtUtc: string | null;
  tokenExpiresAtUtc: string;
  confirmationMessage?: string;
}

export interface StandbySimulatedMessage {
  id: string;
  sessionId: string;
  recipientName: string;
  recipientDestinationMasked: string;
  previewSubject: string;
  previewBody: string;
  recipientPath: string;
  receivedAtUtc: string;
  simulated: true;
}

export interface CreateStandbyInput {
  contactId: string;
  durationSeconds?: number;
  deadlineUtc?: string;
  allowCallback: boolean;
  nextStepCode: string;
  nextStepText?: string;
  shareLocation: boolean;
  locationSnapshot?: StandbyLocationSnapshot | null;
}
