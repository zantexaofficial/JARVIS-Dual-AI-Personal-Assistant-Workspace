import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  autoUpdate,
  flip,
  FloatingPortal,
  offset,
  shift,
  useFloating,
} from '@floating-ui/react';
import { ArrowUpRight, Check, Copy, ExternalLink, Globe } from 'lucide-react';
import { parseInlineMarkdown, parseMarkdownBlocks } from '../utils/markdown.ts';
import { detectLanguage, tokenizeLine, type SyntaxToken } from '../utils/syntax.ts';
import {
  formatSourceDate,
  formatSourcePublisherName,
  getSourceFaviconUrl,
  parseTextWithCitations,
} from '../utils/skills.ts';
import { hasDesktopFinePointer } from '../utils/tooltip.ts';
import type { MessageSource } from '../types.ts';

function tokenColorVar(kind: SyntaxToken['kind']): string {
  switch (kind) {
    case 'comment':
      return 'var(--syn-comment)';
    case 'string':
      return 'var(--syn-string)';
    case 'keyword':
      return 'var(--syn-keyword)';
    case 'number':
      return 'var(--syn-number)';
    case 'fn':
      return 'var(--syn-fn)';
    case 'type':
      return 'var(--syn-type)';
    case 'tag':
      return 'var(--syn-tag)';
    default:
      return 'var(--syn-plain)';
  }
}

const CodeBlock: React.FC<{ language: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);
  const resolvedLang = detectLanguage(`file.${language === 'js' ? 'js' : language === 'ts' ? 'ts' : language === 'py' ? 'py' : language}`);
  const lines = code.split('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  return (
    <div
      className="my-3 overflow-hidden rounded-xl border"
      style={{
        backgroundColor: 'var(--bg-editor)',
        borderColor: 'var(--border-main)',
      }}
    >
      <div
        className="flex items-center justify-between border-b px-3.5 py-2"
        style={{
          backgroundColor: 'var(--bg-activity)',
          borderColor: 'var(--border-soft)',
        }}
      >
        <span
          className="font-mono text-[12px] font-medium"
          style={{ color: 'var(--text-muted)' }}
        >
          {(language || 'code').toLowerCase()}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="jv-hover jv-focus flex items-center gap-1.5 rounded-md border-0 bg-transparent px-2 py-1 text-[12px] font-semibold transition-colors"
          style={{ color: copied ? 'var(--status-ok-text)' : 'var(--text-secondary)' }}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="m-0 overflow-x-auto px-4 py-3 font-mono text-[13px] leading-[1.55]">
        <code>
          {lines.map((line, i) => (
            <div key={i} className="whitespace-pre">
              {tokenizeLine(line, resolvedLang).map((tok, j) => (
                <span
                  key={j}
                  style={{
                    color: tokenColorVar(tok.kind),
                    fontStyle: tok.kind === 'comment' ? 'italic' : 'normal',
                  }}
                >
                  {tok.text}
                </span>
              ))}
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
};

const CitationBadge: React.FC<{
  index: number;
  source: MessageSource;
  onCitationClick?: (sourceNumber: number, source: MessageSource) => void;
}> = ({ index, source, onCitationClick }) => {
  const [open, setOpen] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [finePointer, setFinePointer] = useState<boolean>(() => hasDesktopFinePointer());
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const lastTouchAtRef = useRef(0);

  const publisher = formatSourcePublisherName(source.url, source.domain);
  const pubDate = formatSourceDate(source.publishedDate);
  const titleText = source.title?.trim() || publisher;
  const faviconUrl = getSourceFaviconUrl(source.url, source.faviconUrl);
  const displayUrl = source.url.replace(/^https?:\/\/(www\.)?/, '');

  useEffect(() => {
    setImgFailed(false);
  }, [faviconUrl]);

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
      setOpen(false);
    };
    window.addEventListener('touchstart', markTouch, { passive: true, capture: true });
    return () => window.removeEventListener('touchstart', markTouch, { capture: true });
  }, []);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const { refs, floatingStyles, isPositioned } = useFloating({
    open,
    placement: 'top',
    strategy: 'fixed',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(8),
      flip({ padding: 12, fallbackPlacements: ['bottom', 'top-start', 'bottom-start'] }),
      shift({ padding: 12 }),
    ],
  });

  const scheduleOpen = (delayMs: number) => {
    if (!finePointer || Date.now() - lastTouchAtRef.current < 1200) return;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (open) return;
    if (openTimerRef.current !== null) window.clearTimeout(openTimerRef.current);
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      if (Date.now() - lastTouchAtRef.current >= 1200) setOpen(true);
    }, delayMs);
  };

  const scheduleClose = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
    }, 130);
  };

  const handleOpenSource = () => {
    setOpen(false);
    if (onCitationClick) {
      onCitationClick(index, source);
    } else {
      window.open(source.url, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <>
      <button
        ref={refs.setReference}
        type="button"
        data-testid={`citation-badge-${index}`}
        aria-label={`View source ${index}: ${publisher} — ${titleText}`}
        aria-expanded={open ? true : undefined}
        onPointerEnter={(e) => {
          if (e.pointerType === 'touch') {
            lastTouchAtRef.current = Date.now();
            return;
          }
          scheduleOpen(140);
        }}
        onPointerLeave={scheduleClose}
        onFocus={(e) => {
          if (e.currentTarget.matches?.(':focus-visible')) {
            scheduleOpen(60);
          }
        }}
        onBlur={scheduleClose}
        onClick={handleOpenSource}
        className="jv-press jv-focus mx-0.5 inline-flex h-[18px] min-w-[20px] -translate-y-[1px] cursor-pointer items-center justify-center rounded-md border px-1 align-middle font-mono text-[10.5px] leading-none font-semibold transition-all hover:scale-105"
        style={{
          backgroundColor: open ? 'var(--accent)' : 'var(--bg-active-soft)',
          borderColor: open ? 'var(--accent)' : 'var(--border-composer)',
          color: open ? '#FFFFFF' : 'var(--accent-strong)',
        }}
      >
        {index}
      </button>

      {open && typeof document !== 'undefined' && (
        <FloatingPortal>
          <div
            ref={refs.setFloating}
            data-testid="citation-hover-popover"
            role="tooltip"
            style={{
              ...floatingStyles,
              zIndex: 999,
              visibility: isPositioned ? 'visible' : 'hidden',
            }}
            onPointerEnter={() => {
              if (closeTimerRef.current !== null) {
                window.clearTimeout(closeTimerRef.current);
                closeTimerRef.current = null;
              }
            }}
            onPointerLeave={scheduleClose}
            className="hidden w-[296px] max-w-[calc(100vw-24px)] sm:block"
          >
            <div
              className="jv-frosted-sheet jv-citation-pop overflow-hidden rounded-2xl border p-3 text-left"
              style={{ color: 'var(--text-primary)' }}
            >
              <div className="flex items-center gap-2">
                <span
                  className="flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-md border"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-soft)',
                  }}
                >
                  {faviconUrl && !imgFailed ? (
                    <img
                      src={faviconUrl}
                      alt=""
                      width={14}
                      height={14}
                      referrerPolicy="no-referrer"
                      onError={() => setImgFailed(true)}
                      className="h-3.5 w-3.5 object-contain"
                    />
                  ) : (
                    <Globe size={11} style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                  )}
                </span>
                <span
                  className="min-w-0 truncate text-[11.5px] font-semibold"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {publisher}
                </span>
                {pubDate && (
                  <span className="shrink-0 text-[10.5px]" style={{ color: 'var(--text-faint)' }}>
                    · {pubDate}
                  </span>
                )}
                <span
                  className="ml-auto shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-active-soft)',
                    color: 'var(--accent-strong)',
                  }}
                >
                  [{index}]
                </span>
              </div>

              <div
                className="mt-2 line-clamp-2 text-[12.5px] leading-[1.35] font-bold"
                style={{ color: 'var(--text-primary)' }}
              >
                {titleText}
              </div>

              {source.snippet && (
                <p
                  className="m-0 mt-1.5 line-clamp-3 text-[11.5px] leading-[1.45]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {source.snippet}
                </p>
              )}

              <div
                className="mt-2.5 flex items-center justify-between gap-2 border-t pt-2"
                style={{ borderColor: 'var(--border-soft)' }}
              >
                <span
                  className="min-w-0 flex-1 truncate font-mono text-[10.5px]"
                  style={{ color: 'var(--text-faint)' }}
                >
                  {displayUrl}
                </span>
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpen(false)}
                  className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold no-underline transition-opacity hover:opacity-80"
                  style={{ color: 'var(--accent-strong)' }}
                >
                  <span>Open</span>
                  <ExternalLink size={11} aria-hidden="true" />
                </a>
                <button
                  type="button"
                  onClick={handleOpenSource}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-full border-0 bg-transparent p-0 text-[11px] font-semibold transition-opacity hover:opacity-80"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span>Details</span>
                  <ArrowUpRight size={11} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </FloatingPortal>
      )}
    </>
  );
};

function renderTextWithCitations(
  text: string,
  keyPrefix: string,
  sources?: MessageSource[],
  onCitationClick?: (sourceNumber: number, source: MessageSource) => void,
): React.ReactNode {
  if (!sources || sources.length === 0) return text;
  const segments = parseTextWithCitations(text, sources.length);
  if (segments.length === 1 && segments[0].type === 'text') return text;

  return segments.map((seg, segIdx) => {
    if (seg.type === 'text') {
      return <React.Fragment key={`${keyPrefix}-t-${segIdx}`}>{seg.value}</React.Fragment>;
    }
    const source = sources[seg.index - 1];
    if (!source) return <React.Fragment key={`${keyPrefix}-c-${segIdx}`}>{seg.label}</React.Fragment>;

    return (
      <CitationBadge
        key={`${keyPrefix}-c-${segIdx}`}
        index={seg.index}
        source={source}
        onCitationClick={onCitationClick}
      />
    );
  });
}

function renderInline(
  text: string,
  sources?: MessageSource[],
  onCitationClick?: (sourceNumber: number, source: MessageSource) => void,
): React.ReactNode {
  return parseInlineMarkdown(text).map((span, idx) => {
    switch (span.type) {
      case 'bold':
        return (
          <strong key={idx} className="font-bold">
            {renderTextWithCitations(span.text, `b-${idx}`, sources, onCitationClick)}
          </strong>
        );
      case 'italic':
        return (
          <em key={idx} className="italic">
            {renderTextWithCitations(span.text, `i-${idx}`, sources, onCitationClick)}
          </em>
        );
      case 'code':
        return (
          <code
            key={idx}
            className="rounded-md px-1.5 py-0.5 font-mono text-[12.5px]"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            {span.text}
          </code>
        );
      case 'link':
        return (
          <a
            key={idx}
            href={span.href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-dotted underline-offset-2"
            style={{ color: 'var(--accent-strong)' }}
          >
            {span.text}
          </a>
        );
      default:
        return (
          <React.Fragment key={idx}>
            {renderTextWithCitations(span.text, `p-${idx}`, sources, onCitationClick)}
          </React.Fragment>
        );
    }
  });
}

export const MarkdownRenderer: React.FC<{
  content: string;
  className?: string;
  sources?: MessageSource[];
  onCitationClick?: (sourceNumber: number, source: MessageSource) => void;
}> = ({ content, className = '', sources, onCitationClick }) => {
  const blocks = parseMarkdownBlocks(content);

  return (
    <div className={`space-y-3 text-[15px] leading-[1.68] ${className}`}>
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'heading': {
            const cls =
              block.level === 1
                ? 'text-[19px] font-bold tracking-[-0.015em] pt-2'
                : block.level === 2
                  ? 'text-[16.5px] font-bold tracking-[-0.01em] pt-2'
                  : 'text-[15px] font-bold pt-1';
            return (
              <div key={idx} className={cls}>
                {renderInline(block.text, sources, onCitationClick)}
              </div>
            );
          }
          case 'code':
            return <CodeBlock key={idx} language={block.language} code={block.code} />;
          case 'ul':
            return (
              <ul key={idx} className="list-disc space-y-1.5 pl-5">
                {block.items.map((item, j) => (
                  <li key={j} className="pl-0.5">
                    {renderInline(item, sources, onCitationClick)}
                  </li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={idx} className="list-decimal space-y-1.5 pl-5">
                {block.items.map((item, j) => (
                  <li key={j} className="pl-0.5">
                    {renderInline(item, sources, onCitationClick)}
                  </li>
                ))}
              </ol>
            );
          case 'blockquote':
            return (
              <blockquote
                key={idx}
                className="rounded-xl px-4 py-2.5 text-[14.5px] italic"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                {renderInline(block.text, sources, onCitationClick)}
              </blockquote>
            );
          case 'hr':
            return (
              <hr
                key={idx}
                className="my-3 border-0 border-t"
                style={{ borderColor: 'var(--border-main)' }}
              />
            );
          default:
            return (
              <p key={idx} className="whitespace-pre-wrap">
                {renderInline(block.text, sources, onCitationClick)}
              </p>
            );
        }
      })}
    </div>
  );
};
