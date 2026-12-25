import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Globe } from 'lucide-react';
import type { MessageSource } from '../types.ts';
import {
  dedupeSources,
  formatSourceDate,
  formatSourcePublisherName,
  getSourceFaviconUrl,
} from '../utils/skills.ts';

interface SourceFaviconProps {
  url: string;
  explicitFavicon?: string;
  publisher: string;
  size?: 'sm' | 'md';
}

export const SourceFavicon: React.FC<SourceFaviconProps> = ({
  url,
  explicitFavicon,
  publisher,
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

  const boxClass = size === 'sm' ? 'h-5 w-5 rounded-md' : 'h-8 w-8 rounded-lg';
  const imgClass = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
  const fallbackSize = size === 'sm' ? 11 : 14;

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
          className={`${imgClass} rounded-[3px] object-contain`}
        />
      ) : (
        <Globe size={fallbackSize} strokeWidth={1.9} />
      )}
    </span>
  );
};

interface SourcesSectionProps {
  sources?: MessageSource[];
  loading?: boolean;
  highlightedIndex?: number | null;
  messageId: string;
  className?: string;
}

export const SourcesSection: React.FC<SourcesSectionProps> = ({
  sources = [],
  loading = false,
  highlightedIndex = null,
  messageId,
  className = '',
}) => {
  const cardRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const cleanSources = useMemo(() => dedupeSources(sources), [sources]);

  useEffect(() => {
    if (!highlightedIndex || highlightedIndex < 1 || highlightedIndex > cleanSources.length) return;
    const el = cardRefs.current[highlightedIndex - 1];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    el.focus({ preventScroll: true });
  }, [highlightedIndex, cleanSources.length]);

  if (!loading && cleanSources.length === 0) return null;

  const countLabel = loading
    ? 'Searching verified sources…'
    : `${cleanSources.length} ${cleanSources.length === 1 ? 'source' : 'sources'} found`;

  return (
    <section
      aria-label="Sources and references"
      data-testid="sources-section"
      className={`mt-3.5 rounded-2xl border p-3 sm:p-3.5 ${className}`}
      style={{
        backgroundColor: 'var(--bg-activity)',
        borderColor: 'var(--border-soft)',
      }}
    >
      {/* Header */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2">
          <span
            className="flex h-6 w-6 items-center justify-center rounded-lg"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--accent-strong)',
            }}
            aria-hidden="true"
          >
            <Globe size={13} strokeWidth={2.1} />
          </span>
          <h3
            className="m-0 text-[13px] font-semibold tracking-[-0.01em]"
            style={{ color: 'var(--text-primary)' }}
          >
            Sources &amp; References
          </h3>
        </div>
        <span
          className="rounded-full px-2 py-0.5 text-[11px] font-medium"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          {countLabel}
        </span>
      </div>

      {/* Loading skeletons while web search is running */}
      {loading && cleanSources.length === 0 ? (
        <div
          className="grid grid-cols-1 gap-2 sm:grid-cols-2"
          role="status"
          aria-label="Loading web search sources"
        >
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="flex items-center gap-2.5 rounded-xl border p-2.5"
              style={{
                backgroundColor: 'var(--bg-card-solid)',
                borderColor: 'var(--border-soft)',
              }}
            >
              <div
                className="jv-skeleton h-8 w-8 shrink-0 rounded-lg"
                style={{ '--sk-delay': `${idx * 90}ms` } as React.CSSProperties}
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div
                  className="jv-skeleton h-2.5 w-24 rounded-full"
                  style={{ '--sk-delay': `${idx * 90}ms` } as React.CSSProperties}
                />
                <div
                  className="jv-skeleton h-3 w-11/12 rounded-full"
                  style={{ '--sk-delay': `${idx * 90 + 40}ms` } as React.CSSProperties}
                />
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Responsive Source Cards Grid: stacked on mobile, compact horizontal 2-col on desktop */
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {cleanSources.map((src, idx) => {
            const num = idx + 1;
            const publisher = formatSourcePublisherName(src.url, src.domain);
            const formattedDate = formatSourceDate(src.publishedDate);
            const headline = src.title?.trim() || publisher;
            const isHighlighted = highlightedIndex === num;

            return (
              <a
                key={`${src.url}_${num}`}
                id={`source-${messageId}-${num}`}
                ref={(el) => {
                  cardRefs.current[idx] = el;
                }}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Source ${num}: ${publisher} — ${headline}${formattedDate ? ` (${formattedDate})` : ''}`}
                className="group jv-focus flex min-h-[62px] items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left no-underline transition-all duration-150 hover:-translate-y-[1px]"
                style={{
                  backgroundColor: isHighlighted ? 'var(--bg-active-soft)' : 'var(--bg-card-solid)',
                  borderColor: isHighlighted ? 'var(--accent)' : 'var(--border-card)',
                  boxShadow: isHighlighted
                    ? '0 0 0 2px var(--accent-ring), var(--shadow-card)'
                    : '0 1px 2px rgba(42, 31, 23, 0.04)',
                  color: 'var(--text-primary)',
                }}
              >
                {/* Icon 1: Actual Website Favicon */}
                <div className="pt-0.5">
                  <SourceFavicon
                    url={src.url}
                    explicitFavicon={src.faviconUrl}
                    publisher={publisher}
                  />
                </div>

                {/* Center: Publisher + Date + Headline + Optional Snippet */}
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1.5 text-[11px] leading-tight">
                    <span
                      className="inline-flex shrink-0 items-center rounded px-1 py-[1px] font-mono text-[10px] font-semibold"
                      style={{
                        backgroundColor: isHighlighted ? 'var(--accent)' : 'var(--bg-subtle)',
                        color: isHighlighted ? '#FFFFFF' : 'var(--text-secondary)',
                      }}
                    >
                      [{num}]
                    </span>
                    <span
                      className="truncate font-semibold"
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
                          className="shrink-0 text-[10.5px] font-normal whitespace-nowrap"
                          style={{ color: 'var(--text-faint)' }}
                        >
                          {formattedDate}
                        </span>
                      </>
                    )}
                  </div>

                  <div
                    className="mt-1 line-clamp-2 text-[12.5px] leading-[1.35] font-semibold transition-colors group-hover:underline group-hover:decoration-dotted group-hover:underline-offset-2"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {headline}
                  </div>

                  {src.snippet && (
                    <div
                      className="mt-1 line-clamp-1 text-[11px] leading-snug"
                      style={{ color: 'var(--text-faint)' }}
                    >
                      {src.snippet}
                    </div>
                  )}
                </div>

                {/* Icon 2: External Link Icon */}
                <span
                  className="mt-0.5 shrink-0 opacity-45 transition-all duration-150 group-hover:translate-x-[1px] group-hover:-translate-y-[1px] group-hover:opacity-100"
                  style={{ color: 'var(--accent-strong)' }}
                  aria-hidden="true"
                >
                  <ExternalLink size={14} strokeWidth={2} />
                </span>
              </a>
            );
          })}
        </div>
      )}
    </section>
  );
};
