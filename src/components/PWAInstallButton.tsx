import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../utils/usePWAInstall.ts';
import { Tooltip } from './Tooltip.tsx';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <Tooltip content="Install JARVIS app" side="bottom">
        <button
          type="button"
          onClick={install}
          className="jv-press jv-focus flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-full border-0 p-0 text-[12px] font-extrabold text-[#120A03] shadow-sm transition-transform hover:scale-[1.02] sm:h-[38px] sm:w-auto sm:gap-2 sm:px-3.5 sm:text-[12.5px]"
          style={{
            background: 'linear-gradient(180deg, #FFD066, #F07B18)',
            boxShadow: '0 4px 16px rgba(240,123,24,0.32)',
          }}
        >
          <Download size={15} strokeWidth={2.4} />
          <span className="hidden sm:inline">Install</span>
        </button>
      </Tooltip>
    );
  }

  if (isIOS) {
    return (
      <>
        <Tooltip content="Install on iPhone / iPad" side="bottom">
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="jv-press jv-focus flex h-11 w-11 shrink-0 items-center justify-center gap-2 rounded-full border p-0 text-[12.5px] font-semibold transition-colors sm:h-[38px] sm:w-auto sm:px-3.5"
            style={{
              backgroundColor: 'var(--bg-card-solid)',
              borderColor: 'var(--border-card)',
              color: 'var(--text-primary)',
            }}
          >
            <Download size={15} />
            <span className="hidden sm:inline">Install iOS</span>
          </button>
        </Tooltip>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl border p-6 shadow-2xl"
              style={{
                backgroundColor: 'var(--bg-card-solid)',
                borderColor: 'var(--border-card)',
                color: 'var(--text-primary)',
              }}
            >
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-extrabold">Install on iPhone / iPad</h3>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setShowIOSGuide(false)}
                  className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                >
                  <X size={16} />
                </button>
              </div>
              <p className="text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                1. Tap the <strong>Share</strong> button in your Safari toolbar.<br />
                2. Scroll down and tap <strong>Add to Home Screen</strong> to launch in full screen without browser bars.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-xl py-2.5 text-[13px] font-bold text-[#120A03]"
                style={{ backgroundColor: '#F07B18' }}
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
