import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpCircle, Download, RefreshCw, X } from 'lucide-react';
import {
  APP_VERSION,
  DISMISSED_UPDATE_KEY,
  fetchLatestAppRelease,
  isCapacitorNative,
  isForceUpdateRequired,
  isUpdateAvailable,
  resolveEffectiveApkUrl,
  type AppReleaseInfo,
} from '../utils/appRelease.ts';

interface AppUpdatePromptProps {
  /** Optional explicit dark/light override when rendered on the dark landing page. */
  forceDark?: boolean;
}

export const AppUpdatePrompt: React.FC<AppUpdatePromptProps> = ({ forceDark = false }) => {
  const [remoteRelease, setRemoteRelease] = useState<AppReleaseInfo | null>(null);
  const [swWaiting, setSwWaiting] = useState<ServiceWorker | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [updating, setUpdating] = useState(false);

  const checkRelease = useCallback(async () => {
    const info = await fetchLatestAppRelease();
    if (!info) return;
    setRemoteRelease(info);

    if (isUpdateAvailable(info, APP_VERSION) && !isForceUpdateRequired(info, APP_VERSION)) {
      try {
        const lastDismissed = window.localStorage.getItem(DISMISSED_UPDATE_KEY);
        if (lastDismissed === info.version) {
          setDismissed(true);
          return;
        }
      } catch {
        // Ignore storage errors
      }
      setDismissed(false);
    }
  }, []);

  useEffect(() => {
    void checkRelease();
    const interval = window.setInterval(() => {
      void checkRelease();
    }, 30 * 60 * 1000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkRelease();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Also listen for waiting Service Worker updates on web/PWA
    let regCleanup: (() => void) | undefined;
    if ('serviceWorker' in navigator && !isCapacitorNative()) {
      navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (!reg) return;
          if (reg.waiting) {
            setSwWaiting(reg.waiting);
          }
          const onUpdateFound = () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                setSwWaiting(installing);
              }
            });
          };
          reg.addEventListener('updatefound', onUpdateFound);
          regCleanup = () => reg.removeEventListener('updatefound', onUpdateFound);
        })
        .catch(() => {
          // Ignore SW inspection errors in unsupported contexts
        });
    }

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      regCleanup?.();
    };
  }, [checkRelease]);

  const hasRemoteUpdate = Boolean(remoteRelease && isUpdateAvailable(remoteRelease, APP_VERSION));
  const forceUpdate = Boolean(remoteRelease && isForceUpdateRequired(remoteRelease, APP_VERSION));
  const showPrompt = (hasRemoteUpdate && (!dismissed || forceUpdate)) || Boolean(swWaiting && !dismissed);

  if (!showPrompt) return null;

  const isNative = isCapacitorNative();
  const apkUrl = resolveEffectiveApkUrl(remoteRelease);
  const useApkDownload = isNative && Boolean(apkUrl);
  const targetVersion = remoteRelease?.version && hasRemoteUpdate ? remoteRelease.version : null;

  const handleDismiss = () => {
    if (forceUpdate) return;
    setDismissed(true);
    if (targetVersion) {
      try {
        window.localStorage.setItem(DISMISSED_UPDATE_KEY, targetVersion);
      } catch {
        // Ignore storage errors
      }
    }
  };

  const handleUpdate = async () => {
    setUpdating(true);
    if (useApkDownload && apkUrl) {
      const link = document.createElement('a');
      link.href = apkUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setUpdating(false);
      return;
    }

    if (swWaiting) {
      swWaiting.postMessage({ type: 'SKIP_WAITING' });
    }
    try {
      const reg = await navigator.serviceWorker?.getRegistration?.();
      await reg?.update?.();
    } catch {
      // Proceed to reload regardless
    }
    window.location.reload();
  };

  const cardBg = forceDark ? '#14110F' : 'var(--bg-card-solid)';
  const cardBorder = forceDark ? 'rgba(255,255,255,0.14)' : 'var(--border-card)';
  const textMain = forceDark ? '#F7F3EE' : 'var(--text-primary)';
  const textSub = forceDark ? '#B7AEA4' : 'var(--text-muted)';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-update-title"
      data-testid="app-update-popup"
      className="fixed inset-0 z-[140] flex items-end justify-center bg-black/45 p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-[2px] sm:items-center"
    >
      <div
        className="w-full max-w-[400px] rounded-2xl border p-5 shadow-2xl transition-transform duration-200 motion-reduce:transition-none"
        style={{
          backgroundColor: cardBg,
          borderColor: cardBorder,
          color: textMain,
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
              style={{
                background: 'linear-gradient(180deg, rgba(255,208,102,0.22), rgba(240,123,24,0.16))',
                color: '#E57A1A',
              }}
            >
              <ArrowUpCircle size={22} strokeWidth={2} />
            </div>
            <div>
              <h2 id="app-update-title" className="m-0 text-[16px] font-bold leading-snug">
                New Version Available
              </h2>
              <p className="m-0 mt-0.5 text-[12.5px] font-medium" style={{ color: textSub }}>
                {targetVersion
                  ? `Version v${APP_VERSION} → v${targetVersion}`
                  : 'A fresh update is ready to load'}
              </p>
            </div>
          </div>

          {!forceUpdate && (
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Dismiss update notice"
              className="jv-hover flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-0 bg-transparent"
              style={{ color: textSub }}
            >
              <X size={18} />
            </button>
          )}
        </div>

        {remoteRelease?.releaseNotes && (
          <div
            className="mt-3.5 rounded-xl border px-3 py-2.5 text-[13px] leading-relaxed"
            style={{
              borderColor: cardBorder,
              backgroundColor: forceDark ? 'rgba(255,255,255,0.04)' : 'var(--bg-subtle)',
              color: textMain,
            }}
          >
            {remoteRelease.releaseNotes}
          </div>
        )}

        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {!forceUpdate && (
            <button
              type="button"
              onClick={handleDismiss}
              className="jv-hover flex min-h-[44px] items-center justify-center rounded-xl border px-4 text-[13.5px] font-medium"
              style={{
                borderColor: cardBorder,
                backgroundColor: 'transparent',
                color: textMain,
              }}
            >
              Later
            </button>
          )}

          <button
            type="button"
            onClick={handleUpdate}
            disabled={updating}
            data-testid="app-update-action-btn"
            className="jv-press flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-0 px-5 text-[13.5px] font-bold text-[#120A03] disabled:opacity-60"
            style={{
              background: 'linear-gradient(180deg, #FFD066, #F07B18)',
            }}
          >
            {useApkDownload ? <Download size={16} strokeWidth={2.2} /> : <RefreshCw size={16} strokeWidth={2.2} />}
            <span>{useApkDownload ? 'Download Update' : updating ? 'Updating…' : 'Update'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
