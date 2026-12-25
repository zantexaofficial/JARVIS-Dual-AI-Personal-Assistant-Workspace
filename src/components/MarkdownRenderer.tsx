import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { parseInlineMarkdown, parseMarkdownBlocks } from '../utils/markdown.ts';
import { detectLanguage, tokenizeLine, type SyntaxToken } from '../utils/syntax.ts';
import {
  formatSourceDate,
  formatSourcePublisherName,
  parseTextWithCitations,
} from '../utils/skills.ts';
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

    const publisher = formatSourcePublisherName(source.url, source.domain);
    const pubDate = formatSourceDate(source.publishedDate);
    const titleText = source.title?.trim() || publisher;
    const tooltip = `${publisher}${pubDate ? ` · ${pubDate}` : ''} — ${titleText}`;

    return (
      <button
        key={`${keyPrefix}-c-${segIdx}`}
        type="button"
        title={tooltip}
        aria-label={`View source ${seg.index}: ${publisher} — ${titleText}`}
        onClick={() => {
          if (onCitationClick) {
            onCitationClick(seg.index, source);
          } else {
            window.open(source.url, '_blank', 'noopener,noreferrer');
          }
        }}
        className="jv-press jv-focus mx-0.5 inline-flex h-[18px] min-w-[20px] -translate-y-[1px] items-center justify-center rounded-md border px-1 align-middle font-mono text-[10.5px] leading-none font-semibold transition-colors"
        style={{
          backgroundColor: 'var(--bg-active-soft)',
          borderColor: 'var(--border-composer)',
          color: 'var(--accent-strong)',
        }}
      >
        {seg.index}
      </button>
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
