import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FloatingPortal } from '@floating-ui/react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Globe,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { MessageSource } from '../types.ts';
import {
  dedupeSources,
  formatSourceDate,
  formatSourcePublisherName,
  getSourceFaviconUrl,
} from '../utils/skills.ts';
import { Tooltip } from './Tooltip.tsx';

export interface SourceFaviconProps {
  url: string;
  explicitFavicon?: string;
  publisher: string;
  size?: 'xs' | 'sm' | 'md';
}

export const SourceFavicon: React.FC<SourceFaviconProps> = ({
  url,
  explicitFavicon,
  publisher: _publisher,
  size = 'md',
}) => {
  const [failed, setFailed] = useState(false);
  const faviconUrl = useMemo(
    () => getSourceFaviconUrl(url, explicitFavicon),
    [url, explicitFavicon],
  );

  useEffect(() => {
    setFailed(false);
  }, [faviconUrl]);

  const boxClass =
    size === 'xs'
      ? 'h-[18px] w-[18px] rounded-full'
      : size === 'sm'
        ? 'h-6 w-6 rounded-md'
        : 'h-8 w-8 rounded-lg';
  const imgClass =
    size === 'xs'
      ? 'h-3 w-3 rounded-full'
      : size === 'sm'
        ? 'h-3.5 w-3.5 rounded-[3px]'
        : 'h-4 w-4 rounded-[3px]';
  const fallbackSize = size === 'xs' ? 10 : size === 'sm' ? 12 : 14;

  return (
    <span
      className={`flex shrink-0 items-center justify-center border ${boxClass}`}
      style={{
        backgroundColor: 'var(--bg-subtle)',
        borderColor: 'var(--border-soft)',
        color: 'var(--text-muted)',
      }}
      aria-hidden="true"
    >
      {faviconUrl && !failed ? (
        <img
          src={faviconUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`${imgClass} object-contain`}
        />
      ) : (
        <Globe size={fallbackSize} strokeWidth={1.9} />
      )}
    </span>
  );
};

export interface CompactSourcesIndicatorProps {
  sources?: MessageSource[];
  loading?: boolean;
  onClick: () => void;
  className?: string;
}

/**
 * Compact Sources Indicator displayed in the Chat Response Toolbar alongside Copy, Speak, Retry.
 * [Overlapping website favicons] 10 sources
 */
export const CompactSourcesIndicator: React.FC<CompactSourcesIndicatorProps> = ({
  sources = [],
  loading = false,
  onClick,
  className = '',
}) => {
  const cleanSources = useMemo(() => dedupeSources(sources), [sources]);

  // Unique domains/sources for the 3-4 overlapping favicon icons
  const iconSources = useMemo(() => {
    const seen = new Set<string>();
    const res: MessageSource[] = [];
    for (const s of cleanSources) {
      const pub = formatSourcePublisherName(s.url, s.domain);
      if (!seen.has(pub)) {
        seen.add(pub);
        res.push(s);
      }
      if (res.length >= 4) break;
    }
    return res.length > 0 ? res : cleanSources.slice(0, 3);
  }, [cleanSources]);

  if (loading && cleanSources.length === 0) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label="Searching verified web sources"
        title="Searching verified sources…"
        className={`jv-frosted-pill jv-press jv-focus inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-all md:h-7 md:min-h-0 md:px-2.5 ${className}`}
        style={{ color: 'var(--text-muted)' }}
      >
        <span className="flex items-center gap-1" aria-hidden="true">
          <Globe size={13} className="animate-spin opacity-75" />
        </span>
        <span className="text-[12px]">Searching sources…</span>
      </button>
    );
  }

  if (cleanSources.length === 0) return null;

  const countLabel = `${cleanSources.length} ${cleanSources.length === 1 ? 'source' : 'sources'}`;

  return (
    <Tooltip content={`Open ${countLabel} & citations`} side="top">
      <button
        type="button"
        onClick={onClick}
        aria-label={`View ${cleanSources.length} sources and references`}
        data-testid="compact-sources-indicator"
        className={`jv-frosted-pill jv-press jv-focus group inline-flex min-h-[36px] items-center gap-2 rounded-full border px-3 text-[12px] font-semibold transition-all active:scale-[0.97] hover:brightness-[1.03] cursor-pointer md:h-7 md:min-h-0 md:px-2.5 ${className}`}
        style={{ color: 'var(--text-secondary)' }}
      >
        {/* 3-4 Overlapping Circular Website Favicons with subtle borders */}
        <span className="flex items-center -space-x-1.5" aria-hidden="true">
          {iconSources.map((src, i) => (
            <span
              key={`${src.url}_${i}`}
              className="relative flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-white/90 shadow-2xs overflow-hidden transition-transform group-hover:scale-105 dark:border-[#241812]"
              style={{
                backgroundColor: 'var(--bg-card-solid)',
                zIndex: 10 - i,
              }}
            >
              <SourceFavicon
                url={src.url}
                explicitFavicon={src.faviconUrl}
                publisher={formatSourcePublisherName(src.url, src.domain)}
                size="xs"
              />
            </span>
          ))}
        </span>

        <span className="text-[12px] font-semibold group-hover:text-[var(--text-primary)] transition-colors">
          {countLabel}
        </span>
      </button>
    </Tooltip>
  );
};

export interface ExpandableSourceCardProps {
  source: MessageSource;
  index: number;
  expanded?: boolean;
  onToggleExpand?: () => void;
  highlighted?: boolean;
  domRef?: (node: HTMLDivElement | null) => void;
}

/**
 * Expandable Source Card used in both the Mobile Bottom Sheet and the Desktop Right Sidebar.
 */
export const ExpandableSourceCard: React.FC<ExpandableSourceCardProps> = ({
  source,
  index,
  expanded = false,
  onToggleExpand,
  highlighted = false,
  domRef,
}) => {
  const publisher = formatSourcePublisherName(source.url, source.domain);
  const formattedDate = formatSourceDate(source.publishedDate);
  const headline = source.title?.trim() || publisher;

  return (
    <div
      ref={domRef}
      id={`source-card-${index}`}
      data-highlighted={highlighted}
      data-expanded={expanded}
      className={`jv-focus group flex flex-col rounded-2xl border text-left transition-all duration-200 ${
        highlighted
          ? 'jv-frosted-card-active ring-2 ring-[var(--accent)]'
          : expanded
            ? 'jv-frosted-card-active'
            : 'jv-frosted-card hover:border-[var(--border-main)]'
      }`}
      style={{
        borderColor: highlighted ? 'var(--accent)' : undefined,
      }}
    >
      {/* Collapsed Card Row (always visible, clicking toggles expansion) */}
      <button
        type="button"
        onClick={onToggleExpand}
        aria-expanded={expanded}
        aria-controls={`source-details-${index}`}
        className="flex min-h-[52px] w-full min-w-0 items-start gap-2.5 rounded-2xl border-0 bg-transparent p-3.5 text-left transition-transform duration-150 active:scale-[0.985] cursor-pointer"
      >
        {/* Favicon Icon */}
        <div className="pt-0.5">
          <SourceFavicon
            url={source.url}
            explicitFavicon={source.faviconUrl}
            publisher={publisher}
            size="sm"
          />
        </div>

        {/* Center: Publisher + [index] badge + Headline */}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5 text-[11px] leading-tight">
            <span
              className="inline-flex shrink-0 items-center rounded px-1.5 py-[1px] font-mono text-[10px] font-semibold"
              style={{
                backgroundColor: highlighted ? 'var(--accent)' : 'var(--bg-subtle)',
                color: highlighted ? '#FFFFFF' : 'var(--text-secondary)',
              }}
            >
              [{index}]
            </span>
            <span
              className="truncate font-semibold text-[12px]"
              style={{ color: 'var(--text-secondary)' }}
            >
              {publisher}
            </span>
            {formattedDate && (
              <>
                <span style={{ color: 'var(--text-faint)' }} aria-hidden="true">
                  ·
                </span>
                <span
                  className="shrink-0 text-[10.5px] font-normal"
                  style={{ color: 'var(--text-faint)' }}
                >
                  {formattedDate}
                </span>
              </>
            )}
          </div>

          <div
            className={`mt-1 text-[13px] leading-[1.35] font-semibold transition-colors ${
              expanded ? '' : 'line-clamp-2'
            }`}
            style={{ color: 'var(--text-primary)' }}
          >
            {headline}
          </div>
        </div>

        {/* Right: Expand/Collapse Chevron */}
        <span
          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md opacity-60 transition-transform duration-200 group-hover:opacity-100"
          style={{ color: 'var(--text-muted)' }}
          aria-hidden="true"
        >
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </span>
      </button>

      {/* Expanded Details Section with smooth CSS grid accordion */}
      <div
        className="jv-accordion"
        data-open={expanded ? 'true' : 'false'}
        aria-hidden={!expanded}
      >
        <div className="jv-accordion-inner">
          <div
            id={`source-details-${index}`}
            className="border-t px-3 pt-2.5 pb-3 space-y-2.5 text-[12px]"
            style={{ borderColor: 'var(--border-soft)' }}
          >
            {source.snippet && (
              <p
                className="m-0 text-[12px] leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {source.snippet}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span
                className="inline-flex min-w-0 max-w-[260px] truncate text-[11px] font-mono"
                style={{ color: 'var(--text-faint)' }}
                title={source.url}
              >
                {source.url.replace(/^https?:\/\/(www\.)?/, '')}
              </span>

              <Tooltip content={`Open ${publisher} in a new tab`} side="top">
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="jv-frosted-pill jv-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-semibold no-underline transition-transform active:scale-[0.97]"
                  style={{
                    color: 'var(--accent-strong)',
                  }}
                >
                  <span>Open original article</span>
                  <ExternalLink size={12} strokeWidth={2} />
                </a>
              </Tooltip>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export interface SourcesListProps {
  sources: MessageSource[];
  loading?: boolean;
  highlightedIndex?: number | null;
  activeDomainFilter?: string | null;
  className?: string;
  onOpenSourceUrl?: (url: string) => void;
}

/**
 * Standardized Sources List with frosted search filter, expand-all toggle, and responsive cards.
 */
export const SourcesList: React.FC<SourcesListProps> = ({
  sources = [],
  loading = false,
  highlightedIndex = null,
  activeDomainFilter = null,
  className = '',
}) => {
  const cleanSources = useMemo(() => dedupeSources(sources), [sources]);
  const [expandedMap, setExpandedMap] = useState<Record<number, boolean>>({});
  const [filterQuery, setFilterQuery] = useState('');
  const cardNodeRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  // Auto-expand and scroll to highlighted citation if triggered
  useEffect(() => {
    if (highlightedIndex && highlightedIndex >= 1 && highlightedIndex <= cleanSources.length) {
      setExpandedMap((prev) => ({ ...prev, [highlightedIndex]: true }));
      const el = cardNodeRefs.current.get(highlightedIndex);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  }, [highlightedIndex, cleanSources.length]);

  const filteredSources = useMemo(() => {
    return cleanSources.filter((s) => {
      const pub = formatSourcePublisherName(s.url, s.domain);
      if (activeDomainFilter && pub !== activeDomainFilter) return false;
      if (!filterQuery.trim()) return true;
      const q = filterQuery.toLowerCase();
      const title = (s.title || '').toLowerCase();
      const snippet = (s.snippet || '').toLowerCase();
      const domain = (s.domain || '').toLowerCase();
      return (
        pub.toLowerCase().includes(q) ||
        title.includes(q) ||
        snippet.includes(q) ||
        domain.includes(q)
      );
    });
  }, [cleanSources, filterQuery, activeDomainFilter]);

  const allExpanded =
    filteredSources.length > 0 && filteredSources.every((_, i) => expandedMap[i + 1]);

  const toggleAll = () => {
    const nextState = !allExpanded;
    const next: Record<number, boolean> = {};
    filteredSources.forEach((_, i) => {
      next[i + 1] = nextState;
    });
    setExpandedMap(next);
  };

  if (loading && cleanSources.length === 0) {
    return (
      <div className={`space-y-2.5 ${className}`} role="status" aria-label="Loading sources">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="flex items-center gap-2.5 rounded-xl border p-3"
            style={{
              backgroundColor: 'var(--bg-card-solid)',
              borderColor: 'var(--border-soft)',
            }}
          >
            <div
              className="jv-skeleton h-6 w-6 shrink-0 rounded-md"
              style={{ '--sk-delay': `${idx * 90}ms` } as React.CSSProperties}
            />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div
                className="jv-skeleton h-2.5 w-24 rounded-full"
                style={{ '--sk-delay': `${idx * 90}ms` } as React.CSSProperties}
              />
              <div
                className="jv-skeleton h-3 w-4/5 rounded-full"
                style={{ '--sk-delay': `${idx * 90 + 40}ms` } as React.CSSProperties}
              />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (cleanSources.length === 0) {
    return (
      <div
        className="rounded-xl border border-dashed p-6 text-center"
        style={{
          borderColor: 'var(--border-dashed)',
          backgroundColor: 'transparent',
        }}
      >
        <Globe size={24} className="mx-auto mb-2 opacity-40" />
        <div className="text-[13px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
          No web search sources cited yet
        </div>
        <p className="mt-1 text-[12px] leading-relaxed" style={{ color: 'var(--text-faint)' }}>
          Ask a question about current news or topics using <code>/research</code> or with Web Search enabled to view verified citations here.
        </p>
      </div>
    );
  }

  return (
    <div className={`space-y-3 ${className}`}>
      {/* Controls row: Frosted Search filter & Expand all */}
      <div className="flex items-center justify-between gap-2">
        {cleanSources.length > 3 ? (
          <div className="jv-frosted-input flex min-h-[38px] min-w-0 flex-1 items-center gap-2 rounded-full border px-3 py-1 text-[12.5px]">
            <Search size={13.5} className="shrink-0 opacity-60" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter sources…"
              aria-label="Filter sources"
              className="w-full min-w-0 border-0 bg-transparent text-[13px] outline-none placeholder:opacity-60"
              style={{ color: 'var(--text-primary)' }}
            />
            {filterQuery && (
              <button
                type="button"
                onClick={() => setFilterQuery('')}
                aria-label="Clear filter"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-0 bg-transparent p-0 opacity-65 hover:opacity-100"
                style={{ color: 'inherit' }}
              >
                <X size={13} />
              </button>
            )}
          </div>
        ) : (
          <div className="text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Verified References
          </div>
        )}

        <button
          type="button"
          onClick={toggleAll}
          className="jv-frosted-pill jv-press jv-focus shrink-0 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold transition-transform active:scale-[0.96]"
          style={{ color: 'var(--accent-strong)' }}
        >
          {allExpanded ? 'Collapse all' : 'Expand all'}
        </button>
      </div>

      {/* Cards list */}
      <div className="space-y-2">
        {filteredSources.map((src, idx) => {
          const num = idx + 1;
          const isExpanded = Boolean(expandedMap[num]);
          const isHighlighted = highlightedIndex === num;

          return (
            <ExpandableSourceCard
              key={`${src.url}_${num}`}
              source={src}
              index={num}
              expanded={isExpanded}
              onToggleExpand={() =>
                setExpandedMap((prev) => ({ ...prev, [num]: !prev[num] }))
              }
              highlighted={isHighlighted}
              domRef={(el) => {
                if (el) cardNodeRefs.current.set(num, el);
                else cardNodeRefs.current.delete(num);
              }}
            />
          );
        })}
      </div>
    </div>
  );
};

export interface MobileSourcesBottomSheetProps {
  open: boolean;
  onClose: () => void;
  sources: MessageSource[];
  loading?: boolean;
  highlightedIndex?: number | null;
  title?: string;
}

/**
 * Mobile Expandable Bottom Sheet (<640px) inspired by "Add to chat" mobile panel.
 */
export const MobileSourcesBottomSheet: React.FC<MobileSourcesBottomSheetProps> = ({
  open,
  onClose,
  sources = [],
  loading = false,
  highlightedIndex = null,
  title = 'Sources & References',
}) => {
  const sheetPanelRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartTimeRef = useRef<number>(0);
  const dragCurrentYRef = useRef<number>(0);
  const dragMovedRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const openedAtRef = useRef(0);
  const [selectedDomain, setSelectedDomain] = useState<string | null>(null);
  const cleanSources = useMemo(() => dedupeSources(sources), [sources]);

  const uniqueDomains = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of cleanSources) {
      const pub = formatSourcePublisherName(s.url, s.domain);
      counts.set(pub, (counts.get(pub) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
  }, [cleanSources]);

  useEffect(() => {
    if (open) {
      openedAtRef.current = Date.now();
      dragStartYRef.current = null;
      dragCurrentYRef.current = 0;
      dragMovedRef.current = false;
      setSelectedDomain(null);
      if (sheetPanelRef.current) {
        sheetPanelRef.current.style.transform = '';
        sheetPanelRef.current.style.transition = '';
      }
      if (backdropRef.current) {
        backdropRef.current.style.opacity = '';
        backdropRef.current.style.transition = '';
      }
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = prevOverflow;
      };
    }
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const prefersReducedMotion = () =>
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const startDrag = (clientY: number, fromHandle: boolean) => {
    const scroller = scrollRef.current;
    if (!fromHandle && scroller && scroller.scrollTop > 2) return;
    dragStartYRef.current = clientY;
    dragStartTimeRef.current = performance.now();
    dragCurrentYRef.current = 0;
    dragMovedRef.current = false;
    if (sheetPanelRef.current) sheetPanelRef.current.style.transition = 'none';
    if (backdropRef.current) backdropRef.current.style.transition = 'none';
  };

  const moveDrag = (clientY: number) => {
    if (dragStartYRef.current === null) return;
    const dy = clientY - dragStartYRef.current;
    if (Math.abs(dy) > 8) dragMovedRef.current = true;
    const clamped = Math.max(0, dy);
    dragCurrentYRef.current = clamped;
    if (sheetPanelRef.current) {
      sheetPanelRef.current.style.transform = clamped > 0 ? `translate3d(0, ${clamped}px, 0)` : '';
    }
    if (backdropRef.current) {
      const ratio = Math.max(0.15, 1 - clamped / 340);
      backdropRef.current.style.opacity = String(ratio);
    }
  };

  const endDrag = () => {
    const finalDy = dragCurrentYRef.current;
    const elapsedMs = Math.max(16, performance.now() - dragStartTimeRef.current);
    const velocity = finalDy / elapsedMs;
    dragStartYRef.current = null;
    dragCurrentYRef.current = 0;
    const panel = sheetPanelRef.current;
    const backdrop = backdropRef.current;
    const reduced = prefersReducedMotion();
    const shouldClose = finalDy > 68 || (finalDy > 34 && velocity > 0.45);
    if (shouldClose) {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(10);
        } catch {
          // Ignore unsupported haptics
        }
      }
      if (panel && !reduced) {
        panel.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
        panel.style.transform = 'translate3d(0, 100%, 0)';
      }
      if (backdrop && !reduced) {
        backdrop.style.transition = 'opacity 220ms ease-out';
        backdrop.style.opacity = '0';
      }
      window.setTimeout(() => onClose(), reduced ? 0 : 180);
    } else {
      if (panel) {
        panel.style.transition = reduced ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
        panel.style.transform = '';
      }
      if (backdrop) {
        backdrop.style.transition = reduced ? 'none' : 'opacity 220ms ease-out';
        backdrop.style.opacity = '';
      }
    }
    window.setTimeout(() => {
      dragMovedRef.current = false;
    }, 60);
  };

  const countLabel = `${cleanSources.length} ${cleanSources.length === 1 ? 'source' : 'sources'}`;
  const domainsLabel = `${uniqueDomains.length} ${uniqueDomains.length === 1 ? 'site' : 'sites'}`;

  return (
    <FloatingPortal>
      <div
        ref={backdropRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="mobile-sources-bottom-sheet"
        className="fixed inset-0 z-[140] flex items-end justify-center bg-black/38 px-2 pt-10 pb-[calc(10px+env(safe-area-inset-bottom))] backdrop-blur-[6px] jv-backdrop-fade-in"
        onClick={() => {
          if (Date.now() - openedAtRef.current < 240) return;
          onClose();
        }}
      >
        {/* Outer drag container */}
        <div
          ref={sheetPanelRef}
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest('input, textarea, [data-domain-strip="true"]')) return;
            const t = e.touches[0];
            if (t) startDrag(t.clientY, Boolean(target?.closest('[data-sheet-handle="true"]')));
          }}
          onTouchMove={(e) => {
            if (dragStartYRef.current === null) return;
            const t = e.touches[0];
            if (t) moveDrag(t.clientY);
          }}
          onTouchEnd={endDrag}
          onTouchCancel={endDrag}
          className="w-full max-w-[540px] will-change-transform"
        >
          {/* Inner frosted glass panel */}
          <div
            className="jv-frosted-sheet liquid-sheet-in flex max-h-[84dvh] w-full flex-col rounded-[28px] border px-4 pt-2 pb-4"
            style={{
              color: 'var(--text-primary)',
            }}
          >
            {/* Touch drag handle */}
            <div
              data-sheet-handle="true"
              className="flex shrink-0 cursor-grab justify-center py-2 active:cursor-grabbing touch-none"
              aria-hidden="true"
            >
              <div
                className="h-1.5 w-11 rounded-full opacity-45"
                style={{ backgroundColor: 'var(--text-faint)' }}
              />
            </div>

            {/* Header: Title + Summary Counts + Close Button */}
            <div
              className="flex shrink-0 items-center justify-between border-b pb-3 pt-0.5"
              style={{ borderColor: 'var(--border-soft)' }}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className="jv-frosted-pill flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border"
                  style={{ color: 'var(--accent-strong)' }}
                  aria-hidden="true"
                >
                  <Sparkles size={16} strokeWidth={2.1} />
                </span>
                <div className="min-w-0">
                  <h3 className="m-0 truncate text-[15.5px] font-bold leading-tight tracking-[-0.015em]">
                    {title}
                  </h3>
                  <div
                    className="mt-0.5 text-[11.5px] font-medium"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {loading ? 'Searching verified sources…' : `${countLabel} across ${domainsLabel}`}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close sources sheet"
                className="jv-frosted-pill jv-press jv-focus flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-transform active:scale-95"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X size={17} />
              </button>
            </div>

            {/* Mobile Summary Strip: Quick Domain Filter Pills */}
            {!loading && uniqueDomains.length > 1 && (
              <div
                data-domain-strip="true"
                className="flex shrink-0 items-center gap-1.5 overflow-x-auto py-2.5 pr-5 no-scrollbar touch-pan-x"
                style={{
                  borderBottom: '1px solid var(--border-soft)',
                  maskImage: 'linear-gradient(to right, black 88%, transparent 100%)',
                  WebkitMaskImage: 'linear-gradient(to right, black 88%, transparent 100%)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setSelectedDomain(null)}
                  className="jv-press shrink-0 rounded-full border px-3 py-1.5 text-[11.5px] font-semibold transition-all active:scale-95"
                  style={{
                    backgroundColor: !selectedDomain ? 'var(--accent)' : 'rgba(255,255,255,0.12)',
                    borderColor: !selectedDomain ? 'var(--accent)' : 'var(--border-soft)',
                    color: !selectedDomain ? '#FFFFFF' : 'var(--text-secondary)',
                  }}
                >
                  All ({cleanSources.length})
                </button>
                {uniqueDomains.map(([domain, count]) => {
                  const active = selectedDomain === domain;
                  return (
                    <button
                      key={domain}
                      type="button"
                      onClick={() => setSelectedDomain(active ? null : domain)}
                      className="jv-press shrink-0 rounded-full border px-3 py-1.5 text-[11.5px] font-semibold transition-all active:scale-95"
                      style={{
                        backgroundColor: active ? 'var(--accent)' : 'rgba(255,255,255,0.08)',
                        borderColor: active ? 'var(--accent)' : 'var(--border-soft)',
                        color: active ? '#FFFFFF' : 'var(--text-secondary)',
                      }}
                    >
                      {domain} · {count}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Scrollable list area */}
            <div
              ref={scrollRef}
              className="min-h-0 flex-1 overflow-y-auto pt-3 pb-1 overscroll-contain touch-pan-y"
            >
              <SourcesList
                sources={cleanSources}
                loading={loading}
                highlightedIndex={highlightedIndex}
                activeDomainFilter={selectedDomain}
              />
            </div>
          </div>
        </div>
      </div>
    </FloatingPortal>
  );
};

export interface SourcesSectionProps {
  sources?: MessageSource[];
  loading?: boolean;
  highlightedIndex?: number | null;
  messageId: string;
  className?: string;
  onOpenMobileSheet?: () => void;
  onOpenDesktopSidebar?: () => void;
}

/**
 * Backward-compatible SourcesSection wrapper.
 */
export const SourcesSection: React.FC<SourcesSectionProps> = ({
  sources = [],
  loading = false,
  highlightedIndex = null,
  className = '',
}) => {
  return (
    <section
      aria-label="Sources and references"
      className={`mt-2 rounded-2xl border p-3 ${className}`}
      style={{
        backgroundColor: 'var(--bg-activity)',
        borderColor: 'var(--border-soft)',
      }}
    >
      <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-1.5 text-[12.5px] font-semibold">
          <Globe size={14} className="opacity-75" />
          <span>Sources &amp; References</span>
        </div>
        <span
          className="rounded-full px-2 py-0.5 text-[11px] font-medium"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          {sources.length} sources
        </span>
      </div>
      <SourcesList
        sources={sources}
        loading={loading}
        highlightedIndex={highlightedIndex}
      />
    </section>
  );
};
