import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../utils/useOnlineStatus.ts';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 left-4 z-50 flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[12px] font-semibold shadow-lg lg:bottom-4"
      style={{
        backgroundColor: 'var(--bg-card-solid)',
        borderColor: 'var(--border-card)',
        color: 'var(--text-primary)',
        boxShadow: 'var(--shadow-panel)',
      }}
    >
      <WifiOff size={14} style={{ color: '#F07B18' }} aria-hidden="true" />
      <span>Offline mode — cached workspace active</span>
    </div>
  );
};
