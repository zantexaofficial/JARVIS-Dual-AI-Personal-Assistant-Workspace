import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FloatingPortal } from '@floating-ui/react';
import {
  AlertCircle,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Database,
  ExternalLink,
  Globe,
  PenLine,
  Search,
  X,
} from 'lucide-react';
import type { AiActivityEvent, MessageSource } from '../types.ts';
import { formatSourcePublisherName, getSourceFaviconUrl } from '../utils/skills.ts';
import { Tooltip } from './Tooltip.tsx';

interface ActivityTimelineProps {
  events: AiActivityEvent[];
  isStreaming?: boolean;
  searchSuggestionsHtml?: string;
  isMobile?: boolean;
}

function getEventIcon(ev: AiActivityEvent) {
  switch (ev.type) {
    case 'thought':
      return Brain;
    case 'search':
      return Search;
    case 'memory_read':
      return Database;
    case 'memory_save':
    case 'memory_delete':
      return PenLine;
    case 'tool_call':
    default:
      return Globe;
  }
}

function formatDuration(startedAt: string, endedAt?: string): string | null {
  const s = new Date(startedAt).getTime();
  const e = endedAt ? new Date(endedAt).getTime() : NaN;
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return null;
  const ms = e - s;
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function buildSuggestionsSrcDoc(rawHtml: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;padding:4px 0;background:transparent;font-family:system-ui,-apple-system,sans-serif;overflow-x:auto;}a{text-decoration:none;}</style></head><body>${rawHtml}</body></html>`;
}

const SourceRow: React.FC<{ src: MessageSource }> = ({ src }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const publisher = formatSourcePublisherName(src.url, src.domain);
  const favicon = getSourceFaviconUrl(src.url, src.faviconUrl);

  return (
    <a
      href={src.url}
      target="_blank"
      rel="noopener noreferrer"
      className="jv-frosted-card jv-press flex min-h-[46px] items-center gap-2.5 rounded-xl border px-2.5 py-2 no-underline transition-transform active:scale-[0.98]"
      style={{
        color: 'var(--text-primary)',
      }}
    >
      {favicon && !imgFailed ? (
        <img
          src={favicon}
          alt=""
          width={16}
          height={16}
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-4 w-4 shrink-0 rounded-sm object-contain"
        />
      ) : (
        <Globe size={14} className="shrink-0" style={{ color: 'var(--text-faint)' }} aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12.5px] font-medium leading-tight">
          {src.title || publisher}
        </div>
        <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {publisher}
        </div>
      </div>
      <ExternalLink size={12} className="shrink-0" style={{ color: 'var(--text-faint)' }} aria-hidden="true" />
    </a>
  );
};

export const ActivityTimeline: React.FC<ActivityTimelineProps> = ({
  events,
  isStreaming = false,
  searchSuggestionsHtml,
  isMobile = false,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [sheetMounted, setSheetMounted] = useState(false);
  const [sheetClosing, setSheetClosing] = useState(false);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Direct DOM-ref drag handling for mobile bottom sheet (zero React re-renders during drag)
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const dragRef = useRef<{ startY: number; lastDy: number; active: boolean } | null>(null);

  const sheetOpen = sheetMounted && !sheetClosing;

  const openMobileSheet = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setSheetClosing(false);
    setSheetMounted(true);
  }, []);

  const closeMobileSheet = useCallback((immediate = false) => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    const reduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (immediate || reduced) {
      setSheetClosing(false);
      setSheetMounted(false);
      return;
    }
    setSheetClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setSheetMounted(false);
      setSheetClosing(false);
    }, 230);
  }, []);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isStreaming) {
      return;
    }
    const startMs = Date.now();
    setElapsedSeconds(0);
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isStreaming]);

  // Collapse automatically when streaming finishes
  const prevStreamingRef = useRef(isStreaming);
  useEffect(() => {
    if (prevStreamingRef.current && !isStreaming) {
      setExpanded(false);
    }
    prevStreamingRef.current = isStreaming;
  }, [isStreaming]);

  // Close mobile sheet on Escape & lock background body scroll while open
  useEffect(() => {
    if (!sheetMounted) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMobileSheet();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [sheetMounted, closeMobileSheet]);

  const effectiveSuggestions = useMemo(() => {
    if (searchSuggestionsHtml && searchSuggestionsHtml.trim()) {
      return searchSuggestionsHtml.trim();
    }
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].searchSuggestionsHtml?.trim()) {
        return events[i].searchSuggestionsHtml!.trim();
      }
    }
    return '';
  }, [searchSuggestionsHtml, events]);

  const handleSheetTouchStart = useCallback((e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    dragRef.current = { startY: touch.clientY, lastDy: 0, active: true };
    if (sheetRef.current) sheetRef.current.style.transition = 'none';
    if (backdropRef.current) backdropRef.current.style.transition = 'none';
  }, []);

  const handleSheetTouchMove = useCallback((e: React.TouchEvent) => {
    const drag = dragRef.current;
    const touch = e.touches[0];
    if (!drag?.active || !touch) return;
    const dy = Math.max(0, touch.clientY - drag.startY);
    drag.lastDy = dy;
    if (sheetRef.current) {
      sheetRef.current.style.transform = `translate3d(0, ${dy}px, 0)`;
    }
    if (backdropRef.current) {
      const ratio = Math.max(0, 1 - dy / 320);
      backdropRef.current.style.opacity = String(ratio);
    }
  }, []);

  const handleSheetTouchEnd = useCallback(() => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    const shouldClose = drag.lastDy > 82;
    if (shouldClose) {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(10);
        } catch {
          // Ignore unsupported haptics
        }
      }
      if (sheetRef.current) {
        sheetRef.current.style.transition = 'transform 220ms cubic-bezier(0.4, 0, 1, 1)';
        sheetRef.current.style.transform = 'translate3d(0, 100%, 0)';
      }
      if (backdropRef.current) {
        backdropRef.current.style.transition = 'opacity 200ms ease-in';
        backdropRef.current.style.opacity = '0';
      }
      window.setTimeout(() => closeMobileSheet(true), 210);
    } else {
      if (sheetRef.current) {
        sheetRef.current.style.transition = 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)';
        sheetRef.current.style.transform = 'translate3d(0, 0, 0)';
      }
      if (backdropRef.current) {
        backdropRef.current.style.transition = 'opacity 220ms ease';
        backdropRef.current.style.opacity = '1';
      }
    }
  }, [closeMobileSheet]);

  const safeEvents = Array.isArray(events) ? events : [];
  if (safeEvents.length === 0 && !isStreaming && !effectiveSuggestions) {
    return null;
  }

  // Derive header label strictly from real events (or honest "Thinking" while waiting)
  const latestRunning = [...safeEvents].reverse().find((e) => e.status === 'running');
  const latestThought = [...safeEvents].reverse().find((e) => e.type === 'thought');
  const hasError = safeEvents.some((e) => e.status === 'error');
  const totalElapsed = useMemo(() => {
    if (safeEvents.length === 0) return null;
    const start = new Date(safeEvents[0].startedAt).getTime();
    const ends = safeEvents
      .map((e) => (e.endedAt ? new Date(e.endedAt).getTime() : NaN))
      .filter((n) => !Number.isNaN(n));
    if (Number.isNaN(start) || ends.length === 0) return null;
    const maxEnd = Math.max(...ends);
    if (maxEnd <= start) return null;
    const sec = (maxEnd - start) / 1000;
    return sec < 1 ? `${Math.round(maxEnd - start)}ms` : `${sec.toFixed(1)}s`;
  }, [safeEvents]);

  let headerTitle = 'Thinking';
  if (isStreaming) {
    headerTitle = latestRunning?.title || latestThought?.title || 'Thinking';
  } else if (safeEvents.length > 0) {
    headerTitle = hasError
      ? 'Completed with issues'
      : safeEvents.length === 1
        ? safeEvents[0].title
        : `Completed ${safeEvents.length} steps`;
  }

  const handleToggle = () => {
    if (safeEvents.length === 0) return;
    if (isMobile) {
      if (sheetOpen) {
        closeMobileSheet();
      } else {
        openMobileSheet();
      }
    } else {
      setExpanded((v) => !v);
    }
  };

  const renderEventRows = () => (
    <div className="divide-y" style={{ borderColor: 'var(--border-soft)' }}>
      {safeEvents.map((ev) => {
        const Icon = getEventIcon(ev);
        const isSelected = selectedEventId === ev.id;
        const duration = formatDuration(ev.startedAt, ev.endedAt);
        const hasExtraDetail =
          Boolean(ev.detail) ||
          Boolean(ev.memoryContent) ||
          Boolean(ev.results && ev.results.length > 0);

        return (
          <div key={ev.id} style={{ borderColor: 'var(--border-soft)' }}>
            <button
              type="button"
              onClick={() => hasExtraDetail && setSelectedEventId(isSelected ? null : ev.id)}
              aria-expanded={hasExtraDetail ? isSelected : undefined}
              className="jv-hover flex min-h-[44px] w-full items-center gap-2.5 border-0 bg-transparent px-3 py-2 text-left transition-colors"
              style={{ color: 'var(--text-primary)' }}
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                {ev.status === 'running' ? (
                  <span
                    className="h-2.5 w-2.5 animate-pulse rounded-full motion-reduce:animate-none"
                    style={{ backgroundColor: 'var(--accent)' }}
                    aria-hidden="true"
                  />
                ) : ev.status === 'error' ? (
                  <AlertCircle size={14} style={{ color: '#c44747' }} aria-label="Failed" />
                ) : (
                  <Check size={14} style={{ color: 'var(--status-ok-text, #2f9e6b)' }} aria-label="Done" />
                )}
              </span>

              <Icon
                size={13.5}
                className="shrink-0"
                style={{ color: 'var(--text-faint)' }}
                aria-hidden="true"
              />

              <span
                className="shrink-0 text-[12.5px] font-medium"
                style={{ color: 'var(--text-muted)' }}
              >
                {ev.title}
              </span>

              <span
                className="min-w-0 flex-1 truncate text-[12.5px]"
                style={{ color: 'var(--text-primary)' }}
              >
                {ev.detail}
              </span>

              {duration && ev.status !== 'running' && (
                <span className="shrink-0 text-[11px] tabular-nums" style={{ color: 'var(--text-faint)' }}>
                  {duration}
                </span>
              )}

              {hasExtraDetail && (
                <ChevronRight
                  size={14}
                  className="shrink-0 transition-transform duration-200 motion-reduce:transition-none"
                  style={{
                    color: 'var(--text-faint)',
                    transform: isSelected ? 'rotate(90deg)' : 'rotate(0deg)',
                  }}
                  aria-hidden="true"
                />
              )}
            </button>

            {hasExtraDetail && (
              <div
                className="jv-accordion"
                data-open={isSelected ? 'true' : 'false'}
                aria-hidden={!isSelected}
              >
                <div className="jv-accordion-inner">
                  <div
                    className="space-y-2.5 px-3 pt-0 pb-3 pl-[38px] text-[12.5px]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {ev.memoryTopic && (
                      <div className="text-[11.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        Topic: <span style={{ color: 'var(--text-primary)' }}>{ev.memoryTopic}</span>
                      </div>
                    )}

                    {ev.memoryContent ? (
                      <div
                        className="whitespace-pre-wrap rounded-lg border px-2.5 py-2 text-[12px] leading-relaxed"
                        style={{
                          borderColor: 'var(--border-soft)',
                          backgroundColor: 'var(--bg-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {ev.memoryContent}
                      </div>
                    ) : ev.detail ? (
                      <div
                        className="whitespace-pre-wrap break-words rounded-lg border px-2.5 py-2 text-[12px] leading-relaxed"
                        style={{
                          borderColor: 'var(--border-soft)',
                          backgroundColor: 'var(--bg-subtle)',
                          color: ev.status === 'error' ? '#c44747' : 'var(--text-primary)',
                        }}
                      >
                        {ev.detail}
                      </div>
                    ) : null}

                    {ev.results && ev.results.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>
                          Sources ({ev.results.length})
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {ev.results.map((src, idx) => (
                            <SourceRow key={`${src.url}-${idx}`} src={src} />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  const toggleTooltipText =
    safeEvents.length === 0
      ? ''
      : expanded
        ? 'Hide activity summary'
        : `View activity summary (${safeEvents.length} ${safeEvents.length === 1 ? 'step' : 'steps'})`;

  const toggleButton = (
    <button
      type="button"
      onClick={handleToggle}
      disabled={safeEvents.length === 0}
      aria-expanded={isMobile ? sheetOpen : expanded}
      data-testid="activity-summary-toggle"
      className="jv-frosted-pill jv-press flex min-h-[38px] max-w-full items-center gap-2 rounded-full border px-3.5 py-1.5 text-left transition-all active:scale-[0.97] hover:brightness-[1.03] disabled:cursor-default md:min-h-[34px]"
      style={{
        color: 'var(--text-primary)',
      }}
    >
      {isStreaming ? (
        <span
          className="h-2 w-2 shrink-0 animate-pulse rounded-full motion-reduce:animate-none"
          style={{ backgroundColor: 'var(--accent)' }}
          aria-hidden="true"
        />
      ) : hasError ? (
        <AlertCircle size={13.5} className="shrink-0" style={{ color: '#c44747' }} aria-hidden="true" />
      ) : (
        <Brain size={13.5} className="shrink-0" style={{ color: 'var(--accent-strong)' }} aria-hidden="true" />
      )}

      <span className="min-w-0 truncate text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
        {headerTitle}
      </span>

      {isStreaming ? (
        <span className="shrink-0 text-[11.5px] tabular-nums" style={{ color: 'var(--text-faint)' }}>
          {elapsedSeconds}s
        </span>
      ) : totalElapsed ? (
        <span className="shrink-0 text-[11.5px] tabular-nums" style={{ color: 'var(--text-faint)' }}>
          {totalElapsed}
        </span>
      ) : null}

      {safeEvents.length > 0 && (
        <ChevronDown
          size={14}
          className="ml-0.5 shrink-0 transition-transform duration-200 motion-reduce:transition-none"
          style={{
            color: 'var(--text-faint)',
            transform: !isMobile && expanded ? 'rotate(180deg)' : 'rotate(0deg)',
          }}
          aria-hidden="true"
        />
      )}
    </button>
  );

  return (
    <div className="my-2 w-full max-w-[680px]">
      {safeEvents.length > 0 || isStreaming ? (
        <>
          {!isMobile && toggleTooltipText ? (
            <Tooltip content={toggleTooltipText} side="top">
              {toggleButton}
            </Tooltip>
          ) : (
            toggleButton
          )}

          {/* Desktop inline frosted glass accordion (smooth open + close) */}
          {!isMobile && safeEvents.length > 0 && (
            <div
              className={`jv-accordion ${expanded ? 'mt-1.5' : 'mt-0 pointer-events-none'}`}
              data-open={expanded ? 'true' : 'false'}
              data-testid="activity-desktop-accordion"
              aria-hidden={!expanded}
              style={{
                transitionProperty: 'grid-template-rows, opacity, transform, margin-top',
              }}
            >
              <div className="jv-accordion-inner">
                <div className="jv-frosted-card overflow-hidden rounded-2xl border">
                  {renderEventRows()}
                </div>
              </div>
            </div>
          )}

          {/* Mobile frosted glass bottom sheet portaled to document.body so transforms/overflow never clip it */}
          {isMobile && sheetMounted && safeEvents.length > 0 && (
            <FloatingPortal>
              <div
                className="fixed inset-0 z-[145] flex flex-col justify-end px-2 pt-10 pb-[calc(10px+env(safe-area-inset-bottom))]"
                role="dialog"
                aria-modal="true"
                aria-label="Activity details"
                data-testid="activity-mobile-sheet"
              >
                <div
                  ref={backdropRef}
                  onClick={() => closeMobileSheet()}
                  className={`absolute inset-0 bg-black/40 backdrop-blur-[6px] ${
                    sheetClosing ? 'jv-backdrop-exit' : 'jv-backdrop-enter'
                  }`}
                />
                <div
                  ref={sheetRef}
                  onClick={(e) => e.stopPropagation()}
                  className={`jv-frosted-sheet relative z-10 flex max-h-[78dvh] flex-col overflow-hidden rounded-[28px] border will-change-transform ${
                    sheetClosing ? 'jv-sheet-exit' : 'jv-sheet-enter'
                  }`}
                  style={{
                    paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 12px)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {/* Drag handle */}
                  <div
                    onTouchStart={handleSheetTouchStart}
                    onTouchMove={handleSheetTouchMove}
                    onTouchEnd={handleSheetTouchEnd}
                    className="flex shrink-0 flex-col items-center pt-2.5 pb-1.5 touch-none cursor-grab active:cursor-grabbing"
                  >
                    <div className="h-1.5 w-11 rounded-full opacity-45" style={{ backgroundColor: 'var(--text-faint)' }} />
                  </div>

                  <div
                    className="flex shrink-0 items-center justify-between border-b px-4 pb-3"
                    style={{ borderColor: 'var(--border-soft)' }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="jv-frosted-pill flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border"
                        style={{ color: 'var(--accent-strong)' }}
                        aria-hidden="true"
                      >
                        <Brain size={15} />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-[14.5px] font-bold" style={{ color: 'var(--text-primary)' }}>
                          Activity ({safeEvents.length})
                        </div>
                        <div className="truncate text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          {headerTitle}{totalElapsed ? ` · ${totalElapsed}` : ''}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => closeMobileSheet()}
                      aria-label="Close activity details"
                      className="jv-frosted-pill jv-press flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-transform active:scale-95"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <X size={17} />
                    </button>
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y">
                    {renderEventRows()}
                  </div>
                </div>
              </div>
            </FloatingPortal>
          )}
        </>
      ) : null}

      {/* Required Google Search Suggestions rendered in a script-free sandboxed iframe */}
      {effectiveSuggestions && (
        <div
          className="mt-2 overflow-hidden rounded-lg border px-2 py-1"
          style={{
            borderColor: 'var(--border-soft)',
            backgroundColor: 'var(--bg-subtle)',
          }}
        >
          <iframe
            title="Google Search suggestions"
            sandbox="allow-popups allow-top-navigation-by-user-activation"
            srcDoc={buildSuggestionsSrcDoc(effectiveSuggestions)}
            className="h-[46px] w-full border-0 bg-transparent"
          />
        </div>
      )}
    </div>
  );
};
