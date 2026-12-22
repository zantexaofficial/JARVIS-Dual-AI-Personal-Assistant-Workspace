import React, { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = true,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      onClick={onCancel}
    >
      <div
        className="fade-up w-full max-w-md rounded-2xl border p-5"
        style={{
          backgroundColor: 'var(--bg-card-solid)',
          borderColor: 'var(--border-card)',
          boxShadow: 'var(--shadow-menu)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: danger ? 'var(--status-danger-bg)' : 'var(--bg-active-soft)',
                color: danger ? 'var(--status-danger)' : 'var(--accent-strong)',
              }}
            >
              <AlertTriangle size={18} />
            </span>
            <h2 id="confirm-modal-title" className="text-[16px] font-extrabold tracking-tight">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close dialog"
            className="jv-hover jv-focus flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-transparent"
            style={{ color: 'var(--text-muted)' }}
          >
            <X size={16} />
          </button>
        </div>

        <p
          className="mt-3 text-[13.5px] leading-relaxed font-medium"
          style={{ color: 'var(--text-muted)' }}
        >
          {description}
        </p>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="jv-hover jv-focus h-9 rounded-xl border px-4 text-[13px] font-bold"
            style={{
              backgroundColor: 'var(--bg-card-solid)',
              borderColor: 'var(--border-input)',
              color: 'var(--text-secondary)',
            }}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="jv-focus h-9 rounded-xl border-0 px-4 text-[13px] font-extrabold text-white transition-opacity hover:opacity-90"
            style={{
              backgroundColor: danger ? '#B3261E' : 'var(--accent)',
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
