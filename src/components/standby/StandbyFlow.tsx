import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, AlertCircle, RefreshCw } from 'lucide-react';
import { standbyApi, StandbyApiError } from '../../services/standbyApi';
import type { CreateStandbyInput, StandbyBootstrap, StandbySession } from '../../types/standby';
import { StandbySetupScreen } from './StandbySetupScreen';
import { StandbyActiveScreen } from './StandbyActiveScreen';
import { StandbyDemoInboxModal } from './StandbyDemoInboxModal';
import './standby.css';

interface StandbyFlowProps {
  onBack: () => void;
  onOpenRecipientToken?: (token: string) => void;
}

export const StandbyFlow: React.FC<StandbyFlowProps> = ({ onBack, onOpenRecipientToken }) => {
  const [bootstrap, setBootstrap] = useState<StandbyBootstrap | null>(null);
  const [session, setSession] = useState<StandbySession | null>(null);
  const [showSetup, setShowSetup] = useState<boolean>(false);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);

  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<'checkin' | 'end' | 'refresh' | null>(null);
  const [isInboxOpen, setIsInboxOpen] = useState<boolean>(false);

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const syncServerOffset = (serverTimeUtc?: string) => {
    if (!serverTimeUtc) return;
    const ms = Date.parse(serverTimeUtc);
    if (Number.isFinite(ms)) {
      setServerOffsetMs(ms - Date.now());
    }
  };

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await standbyApi.bootstrap();
      setBootstrap(data);
      syncServerOffset(data.serverTimeUtc);
      setSession(data.session);
      setShowSetup(!data.session || data.session.state !== 'ACTIVE');
    } catch (err) {
      setLoadError(
        err instanceof StandbyApiError
          ? err.message
          : 'Could not reach Saathi Standby server. Standby isn’t active.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  // Refresh session state while ACTIVE or MISSED (awaiting ack) when online
  const refreshSession = useCallback(
    async (silent = false) => {
      if (!session?.id) return;
      if (!silent) {
        setBusyAction('refresh');
        setActionError(null);
      }
      try {
        const res = await standbyApi.getSession(session.id);
        syncServerOffset(res.serverTimeUtc);
        setSession(res.session);
      } catch (err) {
        if (!silent) {
          setActionError(
            err instanceof StandbyApiError
              ? err.message
              : 'Could not refresh status from Saathi server.'
          );
        }
      } finally {
        if (!silent) setBusyAction(null);
      }
    },
    [session?.id]
  );

  useEffect(() => {
    if (!session) return;
    if (
      session.state !== 'ACTIVE' &&
      !(session.state === 'MISSED' && session.delivery.state !== 'ACKNOWLEDGED_BY_CONTACT' && session.delivery.state !== 'DELIVERY_FAILED')
    ) {
      return;
    }

    const interval = window.setInterval(() => {
      if (navigator.onLine) {
        refreshSession(true);
      }
    }, 3000);
    return () => window.clearInterval(interval);
  }, [session, refreshSession]);

  // Re-sync immediately on reconnect
  useEffect(() => {
    if (isOnline && session?.id) {
      refreshSession(true);
    }
  }, [isOnline, session?.id, refreshSession]);

  const handleStart = async (input: CreateStandbyInput) => {
    setSubmitting(true);
    setSetupError(null);
    setActionError(null);
    try {
      const res = await standbyApi.createSession(input);
      syncServerOffset(res.serverTimeUtc);
      setSession(res.session);
      setShowSetup(false);
    } catch (err) {
      setSetupError(
        err instanceof StandbyApiError
          ? err.message
          : 'Saathi did not confirm setup. Please retry.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckIn = async () => {
    if (!session) return;
    setBusyAction('checkin');
    setActionError(null);
    try {
      const res = await standbyApi.checkIn(session.id);
      syncServerOffset(res.serverTimeUtc);
      setSession(res.session);
    } catch (err) {
      setActionError(
        err instanceof StandbyApiError
          ? `${err.message} Your check-in has not reached Saathi and the alert may still go out.`
          : 'Your check-in has not reached Saathi and the alert may still go out.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleEnd = async () => {
    if (!session) return;
    setBusyAction('end');
    setActionError(null);
    try {
      const res = await standbyApi.endSession(session.id);
      syncServerOffset(res.serverTimeUtc);
      setSession(res.session);
    } catch (err) {
      setActionError(
        err instanceof StandbyApiError
          ? `${err.message} Ending Standby has not reached Saathi and the alert may still go out.`
          : 'Ending Standby has not reached Saathi and the alert may still go out.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  if (loading) {
    return (
      <div className="stby-root">
        <header className="stby-header">
          <div className="stby-header-left">
            <button
              type="button"
              className="stby-back-btn"
              onClick={onBack}
              aria-label="Back to Saathi home"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <div className="stby-title">Saathi Standby</div>
              <div className="stby-subtitle">Connecting to server…</div>
            </div>
          </div>
        </header>
        <div className="stby-scroll">
          <div className="stby-card" role="status" aria-live="polite">
            <div className="stby-card-heading">Checking Standby status…</div>
            <div className="stby-caption">
              Standby is only shown as active after Saathi’s server confirms it.
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !bootstrap) {
    return (
      <div className="stby-root">
        <header className="stby-header">
          <div className="stby-header-left">
            <button
              type="button"
              className="stby-back-btn"
              onClick={onBack}
              aria-label="Back to Saathi home"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <div className="stby-title">Saathi Standby</div>
              <div className="stby-subtitle">Not active</div>
            </div>
          </div>
        </header>
        <div className="stby-scroll">
          <div className="stby-status-banner stby-banner-error" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <div>
              <div style={{ fontWeight: 800 }}>Standby isn’t active</div>
              <div style={{ marginTop: 2 }}>
                {loadError || 'Unable to reach the Standby server.'}
              </div>
            </div>
          </div>
          <button type="button" className="stby-btn-primary" onClick={loadBootstrap}>
            <RefreshCw size={16} aria-hidden="true" />
            <span>Retry connection</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      {showSetup || !session ? (
        <StandbySetupScreen
          bootstrap={bootstrap}
          serverOffsetMs={serverOffsetMs}
          submitting={submitting}
          setupError={setupError}
          onStart={handleStart}
          onContactsChanged={async () => {
            const data = await standbyApi.bootstrap();
            setBootstrap(data);
            syncServerOffset(data.serverTimeUtc);
          }}
          onBack={onBack}
          onOpenDemoInbox={() => setIsInboxOpen(true)}
        />
      ) : (
        <StandbyActiveScreen
          session={session}
          serverOffsetMs={serverOffsetMs}
          demoMode={bootstrap.demoMode}
          isOnline={isOnline}
          busyAction={busyAction}
          actionError={actionError}
          onCheckIn={handleCheckIn}
          onEnd={handleEnd}
          onRefresh={() => refreshSession(false)}
          onStartAnother={() => {
            setSetupError(null);
            setActionError(null);
            setShowSetup(true);
          }}
          onBack={onBack}
          onOpenDemoInbox={() => setIsInboxOpen(true)}
        />
      )}

      {isInboxOpen && (
        <StandbyDemoInboxModal
          onClose={() => setIsInboxOpen(false)}
          onOpenRecipientPath={onOpenRecipientToken}
        />
      )}
    </>
  );
};
