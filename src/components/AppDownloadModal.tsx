import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Monitor, Share, Smartphone, X } from 'lucide-react';
import {
  APP_VERSION,
  fetchLatestAppRelease,
  resolveEffectiveApkUrl,
  type AppReleaseInfo,
} from '../utils/appRelease.ts';
import { JarvisLogoMark } from './JarvisLogo.tsx';

interface AppDownloadModalProps {
  open: boolean;
  onClose: () => void;
  isInstallable?: boolean;
  isInstalled?: boolean;
  isIOS?: boolean;
  onInstallPwa?: () => void;
  forceDark?: boolean;
}

export const AppDownloadModal: React.FC<AppDownloadModalProps> = ({
  open,
  onClose,
  isInstallable = false,
  isInstalled = false,
  isIOS = false,
  onInstallPwa,
  forceDark = false,
}) => {
  const [release, setRelease] = useState<AppReleaseInfo | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetchLatestAppRelease().then((info) => {
      if (active && info) setRelease(info);
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const apkUrl = resolveEffectiveApkUrl(release);
  const displayVersion = release?.version || APP_VERSION;

  const cardBg = forceDark ? '#14110F' : 'var(--bg-card-solid)';
  const cardBorder = forceDark ? 'rgba(255,255,255,0.14)' : 'var(--border-card)';
  const subBg = forceDark ? 'rgba(255,255,255,0.04)' : 'var(--bg-subtle)';
  const textMain = forceDark ? '#F7F3EE' : 'var(--text-primary)';
  const textSub = forceDark ? '#B7AEA4' : 'var(--text-muted)';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-download-title"
      data-testid="app-download-modal"
      onClick={onClose}
      className="fixed inset-0 z-[135] flex items-end justify-center bg-black/50 p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-[2px] sm:items-center"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] max-h-[86dvh] overflow-y-auto rounded-2xl border p-5 shadow-2xl"
        style={{
          backgroundColor: cardBg,
          borderColor: cardBorder,
          color: textMain,
        }}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <JarvisLogoMark size={44} variant="icon" assistant="jarvis" />
            <div className="min-w-0">
              <h2 id="app-download-title" className="m-0 text-[18px] font-bold tracking-[-0.015em]">
                Get JARVIS &amp; HANIA App
              </h2>
              <p className="m-0 mt-0.5 text-[13px]" style={{ color: textSub }}>
                Current version v{displayVersion} · Direct install without app stores
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close download dialog"
            className="jv-hover flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-0 bg-transparent"
            style={{ color: textSub }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-3">
          {/* Android APK Card */}
          <div
            className="rounded-xl border p-4"
            style={{ borderColor: cardBorder, backgroundColor: subBg }}
          >
            <div className="flex items-center gap-2.5 mb-2">
              <Smartphone size={18} style={{ color: '#E57A1A' }} aria-hidden="true" />
              <div className="font-semibold text-[14.5px]">Android App (.apk)</div>
            </div>
            <p className="m-0 text-[12.5px] leading-relaxed" style={{ color: textSub }}>
              Direct APK install with native keyboard, status bar, and in-app update notifications.
            </p>

            {apkUrl ? (
              <a
                href={apkUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="android-apk-download-link"
                className="jv-press mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 text-[13.5px] font-bold text-[#120A03] no-underline"
                style={{ background: 'linear-gradient(180deg, #FFD066, #F07B18)' }}
              >
                <Download size={16} strokeWidth={2.2} />
                <span>Download Android APK (v{displayVersion})</span>
              </a>
            ) : (
              <div
                className="mt-3 rounded-lg border px-3 py-2 text-[12px] leading-relaxed"
                style={{
                  borderColor: cardBorder,
                  color: textSub,
                }}
              >
                Android APK link is not set yet. Once GitHub Actions builds your APK, add its URL to{' '}
                <code className="font-mono text-[11.5px]">public/app-version.json</code> or{' '}
                <code className="font-mono text-[11.5px]">VITE_ANDROID_APK_URL</code>.
              </div>
            )}
          </div>

          {/* iOS PWA Card */}
          <div
            className="rounded-xl border p-4"
            style={{ borderColor: cardBorder, backgroundColor: subBg }}
          >
            <div className="flex items-center gap-2.5 mb-2">
              <Share size={17} style={{ color: '#E05B88' }} aria-hidden="true" />
              <div className="font-semibold text-[14.5px]">
                iPhone &amp; iPad {isIOS ? '(Recommended)' : '(PWA)'}
              </div>
            </div>
            <p className="m-0 text-[12.5px] leading-relaxed" style={{ color: textSub }}>
              Open in <strong>Safari</strong> → tap <strong>Share</strong> → choose{' '}
              <strong>Add to Home Screen</strong>. Updates arrive automatically.
            </p>
          </div>

          {/* Desktop / Chrome Instant Install */}
          <div
            className="rounded-xl border p-4"
            style={{ borderColor: cardBorder, backgroundColor: subBg }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Monitor size={17} style={{ color: textMain }} aria-hidden="true" />
                <div className="font-semibold text-[14.5px]">Instant Web App (PWA)</div>
              </div>
              {isInstalled && (
                <span className="inline-flex items-center gap-1 text-[12px] font-medium" style={{ color: '#2f9e6b' }}>
                  <CheckCircle2 size={14} /> Installed
                </span>
              )}
            </div>
            {isInstallable && onInstallPwa ? (
              <button
                type="button"
                onClick={async () => {
                  await onInstallPwa();
                  onClose();
                }}
                className="jv-press mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border px-4 text-[13px] font-semibold"
                style={{
                  borderColor: cardBorder,
                  backgroundColor: cardBg,
                  color: textMain,
                }}
              >
                <Download size={15} />
                <span>Install on this device</span>
              </button>
            ) : (
              <p className="m-0 mt-1.5 text-[12.5px]" style={{ color: textSub }}>
                Already runs seamlessly in standalone mode from your browser menu → Install App.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
