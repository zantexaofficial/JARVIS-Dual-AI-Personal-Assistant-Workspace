import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { isCapacitorNative } from '../utils/appRelease.ts';
import { usePWAInstall } from '../utils/usePWAInstall.ts';
import { Tooltip } from './Tooltip.tsx';
import { AppDownloadModal } from './AppDownloadModal.tsx';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [modalOpen, setModalOpen] = useState(false);

  if (isInstalled || isCapacitorNative()) {
    return null;
  }

  return (
    <>
      <Tooltip content={isInstallable ? 'Download or install app' : 'Get JARVIS & HANIA App'} side="bottom">
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          aria-label="Get app"
          data-testid="header-get-app-btn"
          className={
            isInstallable
              ? 'jv-press jv-focus flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-full border-0 p-0 text-[12px] font-extrabold text-[#120A03] shadow-sm transition-transform hover:scale-[1.02] sm:h-[38px] sm:w-auto sm:gap-2 sm:px-3.5 sm:text-[12.5px]'
              : 'jv-press jv-focus flex h-11 w-11 shrink-0 items-center justify-center gap-2 rounded-full border p-0 text-[12.5px] font-semibold transition-colors sm:h-[38px] sm:w-auto sm:px-3.5'
          }
          style={
            isInstallable
              ? {
                  background: 'linear-gradient(180deg, #FFD066, #F07B18)',
                  boxShadow: '0 4px 16px rgba(240,123,24,0.32)',
                }
              : {
                  backgroundColor: 'var(--bg-card-solid)',
                  borderColor: 'var(--border-card)',
                  color: 'var(--text-primary)',
                }
          }
        >
          <Download size={15} strokeWidth={isInstallable ? 2.4 : 2} />
          <span className="hidden sm:inline">Get App</span>
        </button>
      </Tooltip>

      <AppDownloadModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        isInstallable={isInstallable}
        isInstalled={isInstalled}
        isIOS={isIOS}
        onInstallPwa={install}
      />
    </>
  );
};

