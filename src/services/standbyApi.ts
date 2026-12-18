import type {
  CreateStandbyInput,
  StandbyBootstrap,
  StandbyRecipientView,
  StandbySession,
  StandbySimulatedMessage
} from '../types/standby';

export class StandbyApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly isNetworkError: boolean;

  constructor(message: string, options: { status?: number; code?: string; isNetworkError?: boolean } = {}) {
    super(message);
    this.status = options.status ?? 0;
    this.code = options.code ?? 'NETWORK_ERROR';
    this.isNetworkError = Boolean(options.isNetworkError);
  }
}

const API_BASE = ((import.meta.env.VITE_STANDBY_API_BASE as string | undefined) || '').replace(/\/+$/, '');

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new StandbyApiError('You appear to be offline. This request has not reached Saathi.', {
      code: 'OFFLINE',
      isNetworkError: true
    });
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers || {})
      },
      cache: 'no-store'
    });
  } catch {
    throw new StandbyApiError('Could not reach Saathi Standby server. Please check your connection.', {
      code: 'NETWORK_ERROR',
      isNetworkError: true
    });
  }

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.toLowerCase().includes('application/json');

  let data: Record<string, unknown> = {};
  let parseFailed = false;
  try {
    if (isJson) {
      data = (await res.json()) as Record<string, unknown>;
    } else {
      parseFailed = true;
    }
  } catch {
    parseFailed = true;
    data = {};
  }

  if (!res.ok) {
    throw new StandbyApiError(
      typeof data.message === 'string' ? data.message : 'Request could not be confirmed by Saathi.',
      {
        status: res.status,
        code: typeof data.error === 'string' ? data.error : 'SERVER_ERROR'
      }
    );
  }

  if (parseFailed) {
    throw new StandbyApiError(
      'The Standby server API is not reachable at this deployment yet. Configure VITE_STANDBY_API_BASE or run the local Standby server.',
      {
        status: res.status,
        code: 'BACKEND_NOT_CONFIGURED',
        isNetworkError: true
      }
    );
  }

  return data as T;
}

export const standbyApi = {
  async bootstrap(): Promise<StandbyBootstrap> {
    const data = await requestJson<StandbyBootstrap>('/api/standby/bootstrap', { method: 'GET' });
    if (
      !data ||
      typeof data.serverTimeUtc !== 'string' ||
      !Array.isArray(data.contacts) ||
      !Array.isArray(data.presets)
    ) {
      throw new StandbyApiError(
        'The Standby server returned an unexpected response. Standby isn’t active.',
        {
          code: 'INVALID_BOOTSTRAP',
          isNetworkError: true
        }
      );
    }
    return data;
  },

  createSession(input: CreateStandbyInput): Promise<{ session: StandbySession; serverTimeUtc: string }> {
    return requestJson<{ session: StandbySession; serverTimeUtc: string }>('/api/standby/sessions', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  },

  getSession(sessionId: string): Promise<{ session: StandbySession; serverTimeUtc: string }> {
    return requestJson<{ session: StandbySession; serverTimeUtc: string }>(
      `/api/standby/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'GET' }
    );
  },

  checkIn(
    sessionId: string
  ): Promise<{ session: StandbySession; alreadyResolved: boolean; serverTimeUtc: string }> {
    return requestJson<{ session: StandbySession; alreadyResolved: boolean; serverTimeUtc: string }>(
      `/api/standby/sessions/${encodeURIComponent(sessionId)}/check-in`,
      { method: 'POST' }
    );
  },

  endSession(
    sessionId: string
  ): Promise<{ session: StandbySession; alreadyResolved: boolean; serverTimeUtc: string }> {
    return requestJson<{ session: StandbySession; alreadyResolved: boolean; serverTimeUtc: string }>(
      `/api/standby/sessions/${encodeURIComponent(sessionId)}/end`,
      { method: 'POST' }
    );
  },

  getRecipientView(token: string): Promise<StandbyRecipientView> {
    return requestJson<StandbyRecipientView>(`/api/standby/recipient/${encodeURIComponent(token)}`, {
      method: 'GET'
    });
  },

  acknowledgeRecipient(token: string): Promise<StandbyRecipientView> {
    return requestJson<StandbyRecipientView>(
      `/api/standby/recipient/${encodeURIComponent(token)}/ack`,
      { method: 'POST' }
    );
  },

  listDemoInbox(): Promise<{
    simulated: boolean;
    deliveryMode: 'live' | 'simulated';
    note: string;
    messages: StandbySimulatedMessage[];
  }> {
    return requestJson('/api/standby/demo-inbox', { method: 'GET' });
  }
};

export function formatLocalTime(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function formatLocalDateTime(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

export function formatCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return '0:00';
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}h ${minutes}m remaining`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')} remaining`;
}
