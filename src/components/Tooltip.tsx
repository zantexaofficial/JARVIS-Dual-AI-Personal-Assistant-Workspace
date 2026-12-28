import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  autoUpdate,
  flip,
  FloatingPortal,
  offset,
  shift,
  useFloating,
  type Placement,
} from '@floating-ui/react';
import { canShowHoverTooltip, hasDesktopFinePointer } from '../utils/tooltip.ts';

interface TooltipProps {
  content: string;
  children: React.ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
}

const TOUCH_SUPPRESSION_MS = 1200;

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  side = 'top',
  className = '',
}) => {
  const [visible, setVisible] = useState(false);
  const [finePointer, setFinePointer] = useState<boolean>(() => hasDesktopFinePointer());
  const openTimerRef = useRef<number | null>(null);
  const lastTouchAtRef = useRef<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const update = () => setFinePointer(Boolean(mq.matches));
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const markTouch = () => {
      lastTouchAtRef.current = Date.now();
      if (openTimerRef.current) {
        window.clearTimeout(openTimerRef.current);
        openTimerRef.current = null;
      }
      setVisible(false);
    };
    window.addEventListener('touchstart', markTouch, { passive: true, capture: true });
    return () => window.removeEventListener('touchstart', markTouch, { capture: true });
  }, []);

  const clearTimer = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  }, []);

  const hideTooltip = useCallback(() => {
    clearTimer();
    setVisible(false);
  }, [clearTimer]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hideTooltip();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, hideTooltip]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  const placement: Placement = side;
  const fallbackPlacements: Placement[] | undefined =
    side === 'top'
      ? ['bottom']
      : side === 'bottom'
        ? ['top']
        : side === 'left'
          ? ['right']
          : ['left'];
  const { refs, floatingStyles, isPositioned } = useFloating({
    open: visible && Boolean(content),
    placement,
    strategy: 'fixed',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(8),
      flip({
        padding: 10,
        boundary: [],
        rootBoundary: 'viewport',
        fallbackPlacements,
      }),
      shift({
        padding: 10,
        boundary: [],
        rootBoundary: 'viewport',
      }),
    ],
  });

  const isRecentTouch = () => Date.now() - lastTouchAtRef.current < TOUCH_SUPPRESSION_MS;

  const scheduleShow = (delayMs: number, pointerType?: string) => {
    clearTimer();
    if (
      !canShowHoverTooltip({
        hasContent: Boolean(content),
        finePointer,
        recentTouch: isRecentTouch(),
        pointerType,
      })
    ) {
      setVisible(false);
      return;
    }
    if (delayMs <= 0) {
      setVisible(true);
      return;
    }
    openTimerRef.current = window.setTimeout(() => {
      if (
        canShowHoverTooltip({
          hasContent: Boolean(content),
          finePointer,
          recentTouch: isRecentTouch(),
          pointerType,
        })
      ) {
        setVisible(true);
      }
    }, delayMs);
  };

  return (
    <>
      <span
        ref={refs.setReference}
        className={`relative inline-flex items-center justify-center ${className}`}
        onPointerEnter={(e) => {
          if (e.pointerType === 'touch') {
            lastTouchAtRef.current = Date.now();
            hideTooltip();
            return;
          }
          scheduleShow(240, e.pointerType);
        }}
        onPointerLeave={hideTooltip}
        onPointerDown={(e) => {
          if (e.pointerType === 'touch') {
            lastTouchAtRef.current = Date.now();
          }
          hideTooltip();
        }}
        onClick={hideTooltip}
        onFocus={(e) => {
          // Show only for real keyboard focus-visible, never for mobile tap focus
          const target = e.target as HTMLElement | null;
          const isFocusVisible = Boolean(target?.matches?.(':focus-visible'));
          if (isFocusVisible) {
            scheduleShow(80, 'keyboard');
          }
        }}
        onBlur={hideTooltip}
      >
        {children}
      </span>

      {visible && content && typeof document !== 'undefined' && (
        <FloatingPortal>
          <div
            ref={refs.setFloating}
            role="tooltip"
            style={{
              ...floatingStyles,
              zIndex: 999,
              visibility: isPositioned ? 'visible' : 'hidden',
              backgroundColor: 'var(--bg-card-solid, #1E1915)',
              color: 'var(--text-primary, #FFF3DC)',
              border: '1px solid var(--border-card, #3D3025)',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.28)',
            }}
            className="pointer-events-none hidden max-w-[240px] rounded-[9px] px-2.5 py-1 text-[11.5px] font-semibold tracking-wide whitespace-nowrap sm:block"
          >
            {content}
          </div>
        </FloatingPortal>
      )}
    </>
  );
};
