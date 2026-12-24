import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Check, Clock, Info, Repeat, Sparkles, X } from 'lucide-react';
import type { TaskRepeat } from '../types.ts';
import { formatReminderLabel, formatRepeatBadge } from '../utils/sounds.ts';

export interface ActiveReminderNotification {
  convId: string;
  taskId: string;
  text: string;
  dueAt: string;
  repeat?: TaskRepeat;
}

export interface LiquidToastNotice {
  id: string;
  title: string;
  message?: string;
  tone?: 'info' | 'success' | 'accent';
}

interface LiquidNotificationCenterProps {
  reminder: ActiveReminderNotification | null;
  toast: LiquidToastNotice | null;
  accentHex?: string;
  onDismissReminder: () => void;
  onCompleteReminder: (convId: string, taskId: string) => void;
  onSnoozeReminder: (convId: string, taskId: string) => void;
  onDismissToast: () => void;
}

/**
 * iOS Liquid Glass Dynamic Island-style top-center notification surface.
 * Slides smoothly down from the top center with translucent glass refraction,
 * specular rim highlights, and swipe-up-to-dismiss touch physics.
 */
export const LiquidNotificationCenter: React.FC<LiquidNotificationCenterProps> = ({
  reminder,
  toast,
  accentHex = '#C2511F',
  onDismissReminder,
  onCompleteReminder,
  onSnoozeReminder,
  onDismissToast,
}) => {
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startYRef = useRef<number | null>(null);

  useEffect(() => {
    setDragY(0);
    setDragging(false);
    startYRef.current = null;
  }, [reminder?.taskId, toast?.id]);

  if (typeof document === 'undefined') return null;
  if (!reminder && !toast) return null;

  const isReminder = Boolean(reminder);
  const dismissActive = () => {
    if (isReminder) onDismissReminder();
    else onDismissToast();
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    startYRef.current = e.touches[0]?.clientY ?? null;
    setDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (startYRef.current === null) return;
    const dy = (e.touches[0]?.clientY ?? startYRef.current) - startYRef.current;
    // Allow crisp upward swipe-to-dismiss with slight downward rubber resistance
    if (dy < 0) {
      setDragY(Math.max(-96, dy));
    } else {
      setDragY(Math.min(18, dy * 0.25));
    }
  };

  const handleTouchEnd = () => {
    const finalY = dragY;
    startYRef.current = null;
    setDragging(false);
    if (finalY <= -34) {
      dismissActive();
    } else {
      setDragY(0);
    }
  };

  const opacityFade = dragY < -10 ? Math.max(0.25, 1 + dragY / 110) : 1;

  return createPortal(
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-[130] flex flex-col items-center px-3 pt-[max(10px,env(safe-area-inset-top))]"
      aria-live={isReminder ? 'assertive' : 'polite'}
    >
      <div
        role={isReminder ? 'alert' : 'status'}
        data-testid={isReminder ? 'liquid-reminder-notification' : 'liquid-toast-notification'}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className={`pointer-events-auto liquid-island-glass liquid-island-in relative overflow-hidden ${
          isReminder
            ? 'w-[min(368px,calc(100vw-24px))] rounded-[28px] p-3.5'
            : 'w-auto max-w-[min(340px,calc(100vw-24px))] rounded-full px-3.5 py-2'
        }`}
        style={{
          transform: dragY !== 0 ? `translate3d(0, ${dragY}px, 0) scale(${1 - Math.abs(dragY) * 0.0012})` : undefined,
          transition: dragging ? 'none' : 'transform 280ms cubic-bezier(0.22, 1.15, 0.36, 1), opacity 220ms ease',
          opacity: opacityFade,
          ['--island-accent' as string]: accentHex,
        }}
      >
        {/* Liquid specular glass highlight edge */}
        <span
          aria-hidden="true"
          className="liquid-island-sheen pointer-events-none absolute inset-x-4 top-0 h-px rounded-full"
        />

        {reminder ? (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-start gap-3">
              <div
                className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px]"
                style={{
                  background: `linear-gradient(145deg, ${accentHex}2E, ${accentHex}14)`,
                  color: accentHex,
                  boxShadow: `inset 0 1px 0 rgba(255,255,255,0.45), 0 4px 12px ${accentHex}22`,
                }}
              >
                <Bell size={18} strokeWidth={2.2} />
                <span
                  className="pulse-soft absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white/80 dark:ring-[#1E1610]"
                  style={{ backgroundColor: accentHex }}
                />
              </div>

              <div className="min-w-0 flex-1 pt-0.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold">
                    <span
                      className="inline-flex shrink-0 items-center gap-1 tracking-wide uppercase"
                      style={{ color: accentHex }}
                    >
                      {reminder.repeat && reminder.repeat !== 'none' && <Repeat size={10} />}
                      {formatRepeatBadge(reminder.repeat) || 'Reminder'}
                    </span>
                    <span style={{ color: 'var(--text-faint)' }} aria-hidden="true">
                      ·
                    </span>
                    <span
                      className="inline-flex min-w-0 items-center gap-1 truncate font-medium"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Clock size={10} className="shrink-0 opacity-75" />
                      {formatReminderLabel(reminder.dueAt) || 'Now'}
                    </span>
                  </div>

                  <button
                    type="button"
                    aria-label="Stop reminder"
                    title="Dismiss"
                    onClick={onDismissReminder}
                    className="jv-focus -mt-0.5 -mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-0 bg-black/[0.06] transition-transform hover:scale-105 active:scale-95 dark:bg-white/[0.12]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X size={13} strokeWidth={2.3} />
                  </button>
                </div>

                <div
                  className="mt-1 line-clamp-2 text-[14px] leading-snug font-semibold tracking-[-0.01em]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {reminder.text}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 pl-[52px]">
              <button
                type="button"
                onClick={() => onCompleteReminder(reminder.convId, reminder.taskId)}
                className="jv-press jv-focus inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full border-0 px-3.5 text-[12.5px] font-semibold text-white"
                style={{
                  background: `linear-gradient(135deg, ${accentHex}, ${accentHex}DD)`,
                  boxShadow: `0 6px 16px ${accentHex}3D, inset 0 1px 0 rgba(255,255,255,0.32)`,
                }}
              >
                <Check size={13} strokeWidth={2.6} />
                <span>Done</span>
              </button>
              <button
                type="button"
                onClick={() => onSnoozeReminder(reminder.convId, reminder.taskId)}
                className="jv-press jv-focus inline-flex h-8 items-center justify-center rounded-full border border-black/[0.08] bg-black/[0.045] px-3.5 text-[12.5px] font-semibold transition-colors hover:bg-black/[0.08] dark:border-white/[0.14] dark:bg-white/[0.09] dark:hover:bg-white/[0.15]"
                style={{ color: 'var(--text-primary)' }}
              >
                +5 min
              </button>
            </div>

            {/* Subtle iOS home/grabber indicator hinting swipe-up to dismiss */}
            <div className="flex justify-center pt-0.5" aria-hidden="true">
              <span className="h-1 w-9 rounded-full bg-black/15 dark:bg-white/22" />
            </div>
          </div>
        ) : toast ? (
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
              style={{
                backgroundColor:
                  toast.tone === 'success'
                    ? 'rgba(47, 158, 107, 0.18)'
                    : toast.tone === 'accent'
                      ? `${accentHex}22`
                      : 'rgba(120, 100, 80, 0.14)',
                color:
                  toast.tone === 'success'
                    ? 'var(--status-ok-text)'
                    : toast.tone === 'accent'
                      ? accentHex
                      : 'var(--text-secondary)',
              }}
              aria-hidden="true"
            >
              {toast.tone === 'success' ? (
                <Check size={13} strokeWidth={2.5} />
              ) : toast.tone === 'accent' ? (
                <Sparkles size={13} strokeWidth={2.2} />
              ) : (
                <Info size={13} strokeWidth={2.2} />
              )}
            </span>
            <div className="min-w-0">
              <div
                className="truncate text-[13px] leading-tight font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                {toast.title}
              </div>
              {toast.message && (
                <div
                  className="truncate text-[11px] leading-tight"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {toast.message}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onDismissToast}
              aria-label="Dismiss notification"
              className="jv-focus -mr-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-0 bg-transparent opacity-55 hover:opacity-100"
              style={{ color: 'var(--text-muted)' }}
            >
              <X size={12} />
            </button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
};
