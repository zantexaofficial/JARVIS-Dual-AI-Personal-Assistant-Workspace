import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Braces,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Globe,
  Image as ImageIcon,
  Presentation,
  X,
} from 'lucide-react';
import type { ChatAttachment } from '../types.ts';
import {
  classifyFileAttachment,
  formatFileSize,
  type FileCategory,
} from '../utils/fileTypes.ts';

function renderCategoryIcon(category: FileCategory, size: number) {
  switch (category) {
    case 'html':
      return <Globe size={size} strokeWidth={2} />;
    case 'pdf':
      return <FileText size={size} strokeWidth={2} />;
    case 'code':
      return <FileCode2 size={size} strokeWidth={2} />;
    case 'data':
      return <Braces size={size} strokeWidth={2} />;
    case 'spreadsheet':
      return <FileSpreadsheet size={size} strokeWidth={2} />;
    case 'presentation':
      return <Presentation size={size} strokeWidth={2} />;
    case 'archive':
      return <FileArchive size={size} strokeWidth={2} />;
    case 'audio':
      return <FileAudio size={size} strokeWidth={2} />;
    case 'video':
      return <FileVideo size={size} strokeWidth={2} />;
    case 'image':
      return <ImageIcon size={size} strokeWidth={2} />;
    case 'document':
    case 'text':
      return <FileText size={size} strokeWidth={2} />;
    default:
      return <FileIcon size={size} strokeWidth={2} />;
  }
}

export const FileTypeBadge: React.FC<{
  name: string;
  mimeType?: string;
  size?: 'sm' | 'md' | 'lg';
}> = ({ name, mimeType, size = 'md' }) => {
  const meta = classifyFileAttachment(name, mimeType);
  const dims =
    size === 'sm'
      ? 'h-8 w-8 rounded-lg'
      : size === 'lg'
        ? 'h-14 w-14 rounded-2xl'
        : 'h-10 w-10 rounded-xl';
  const iconSize = size === 'sm' ? 16 : size === 'lg' ? 28 : 20;

  return (
    <span
      className={`relative flex shrink-0 items-center justify-center ${dims}`}
      style={{
        backgroundColor: meta.softBg,
        color: meta.accentHex,
        border: `1px solid ${meta.accentHex}29`,
      }}
      aria-hidden="true"
    >
      {renderCategoryIcon(meta.category, iconSize)}
      {size !== 'sm' && meta.category !== 'generic' && meta.ext && (
        <span
          className="absolute -bottom-1 rounded px-1 py-[1px] text-[7.5px] leading-none font-extrabold tracking-wide text-white shadow-sm"
          style={{ backgroundColor: meta.accentHex }}
        >
          {meta.ext.slice(0, 4)}
        </span>
      )}
    </span>
  );
};

export const ComposerFileCard: React.FC<{
  file: ChatAttachment;
  onRemove: () => void;
  onPreview?: () => void;
}> = ({ file, onRemove, onPreview }) => {
  const meta = classifyFileAttachment(file.name, file.mimeType);
  const sizeLabel = formatFileSize(file.sizeBytes);

  return (
    <div
      className="group flex max-w-[240px] items-center gap-2.5 rounded-2xl border py-2 pr-2 pl-2.5 transition-colors"
      style={{
        backgroundColor: 'var(--bg-subtle)',
        borderColor: 'var(--border-card)',
        color: 'var(--text-primary)',
        boxShadow: 'var(--shadow-bubble)',
      }}
    >
      <button
        type="button"
        onClick={onPreview}
        className="jv-focus flex min-w-0 flex-1 items-center gap-2.5 border-0 bg-transparent p-0 text-left"
        style={{ color: 'inherit' }}
        aria-label={`Preview ${file.name}`}
      >
        <FileTypeBadge name={file.name} mimeType={file.mimeType} size="sm" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] leading-tight font-semibold">
            {file.name}
          </span>
          <span
            className="mt-0.5 block truncate text-[10.5px] font-medium"
            style={{ color: 'var(--text-faint)' }}
          >
            {meta.ext}
            {sizeLabel ? ` · ${sizeLabel}` : ''}
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${file.name}`}
        className="jv-press jv-focus flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-0 bg-transparent opacity-65 hover:opacity-100"
        style={{ color: 'var(--text-secondary)' }}
      >
        <X size={13} />
      </button>
    </div>
  );
};

export const ChatFileCard: React.FC<{
  file: ChatAttachment;
  onPreview: () => void;
}> = ({ file, onPreview }) => {
  const meta = classifyFileAttachment(file.name, file.mimeType);
  const sizeLabel = formatFileSize(file.sizeBytes);
  const subtitle = [meta.typeLabel, sizeLabel].filter(Boolean).join(' · ');

  return (
    <button
      type="button"
      onClick={onPreview}
      data-testid="chat-file-card"
      className="jv-card-lift jv-focus flex w-full max-w-[300px] items-center gap-3 rounded-2xl border px-3 py-2.5 text-left"
      style={{
        backgroundColor: 'var(--bg-card-solid)',
        borderColor: 'var(--border-card)',
        color: 'var(--text-primary)',
      }}
      aria-label={`Preview ${file.name}`}
    >
      <FileTypeBadge name={file.name} mimeType={file.mimeType} size="md" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px] leading-tight font-semibold">
          {file.name}
        </div>
        <div
          className="mt-0.5 truncate text-[11.5px] font-medium"
          style={{ color: 'var(--text-faint)' }}
        >
          {subtitle}
        </div>
      </div>
      <Eye
        size={15}
        className="shrink-0 opacity-50"
        style={{ color: 'var(--text-muted)' }}
        aria-hidden="true"
      />
    </button>
  );
};

export const ChatImageTile: React.FC<{
  image: ChatAttachment;
  single?: boolean;
  onPreview: () => void;
}> = ({ image, single = false, onPreview }) => {
  const [failed, setFailed] = useState(false);
  const displaySrc = image.url || image.dataUrl;

  if (!displaySrc || failed) {
    return (
      <ChatFileCard
        file={{
          ...image,
          kind: 'file',
          mimeType: image.mimeType || 'image/jpeg',
        }}
        onPreview={onPreview}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={onPreview}
      data-testid="chat-image-tile"
      aria-label={`Open image ${image.name}`}
      className={`jv-card-lift jv-focus group relative block overflow-hidden rounded-2xl border bg-[var(--bg-subtle)] p-0 ${
        single ? 'max-h-[280px] max-w-[260px]' : 'aspect-square w-full'
      }`}
      style={{
        borderColor: 'var(--border-card)',
      }}
    >
      <img
        src={displaySrc}
        alt={image.name}
        onError={() => setFailed(true)}
        className={`block bg-[var(--bg-subtle)] object-cover transition-transform duration-300 group-hover:scale-[1.02] ${
          single ? 'max-h-[280px] w-full max-w-[260px]' : 'h-full w-full'
        }`}
      />
    </button>
  );
};

export interface PreviewModalTarget {
  name: string;
  kind: 'image' | 'file';
  mimeType: string;
  sizeBytes?: number;
  dataUrl?: string;
  url?: string;
  fileId?: string;
  isCloud?: boolean;
  textContent?: string;
  subtitle?: string;
  conversationId?: string;
}

export const FilePreviewModal: React.FC<{
  file: PreviewModalTarget | null;
  accentHex: string;
  onClose: () => void;
  onJumpToChat?: (conversationId: string) => void;
}> = ({ file, accentHex, onClose, onJumpToChat }) => {
  const [htmlTab, setHtmlTab] = useState<'preview' | 'code'>('preview');
  const [copied, setCopied] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setHtmlTab('preview');
    setCopied(false);
    setImgFailed(false);
  }, [file]);

  useEffect(() => {
    if (!file) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [file, onClose]);

  if (!file || typeof document === 'undefined') return null;

  const meta = classifyFileAttachment(file.name, file.mimeType);
  const sizeLabel = formatFileSize(file.sizeBytes);
  const effectiveUrl = file.url || file.dataUrl;
  const isHtmlPreviewable = meta.previewKind === 'html' && Boolean(file.textContent);
  const isImagePreviewable = file.kind === 'image' && Boolean(effectiveUrl) && !imgFailed;
  const isPdfPreviewable = meta.previewKind === 'pdf' && Boolean(effectiveUrl);
  const isAudioPreviewable = meta.previewKind === 'audio' && Boolean(effectiveUrl);
  const isVideoPreviewable = meta.previewKind === 'video' && Boolean(effectiveUrl);
  const hasText = typeof file.textContent === 'string' && file.textContent.length > 0;

  const handleCopy = async () => {
    if (!file.textContent) return;
    try {
      await navigator.clipboard.writeText(file.textContent);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownload = () => {
    try {
      let href = effectiveUrl || '';
      let revokeAfter = false;
      if (!href && hasText) {
        const blob = new Blob([file.textContent || ''], {
          type: file.mimeType || 'text/plain;charset=utf-8',
        });
        href = URL.createObjectURL(blob);
        revokeAfter = true;
      }
      if (!href) return;
      const a = document.createElement('a');
      a.href = href;
      a.download = file.name || 'download';
      if (href.startsWith('http')) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (revokeAfter) window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch {
      // Ignore download errors
    }
  };

  const canDownload = Boolean(effectiveUrl || hasText);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${file.name}`}
      className="fixed inset-0 z-[110] flex h-[100dvh] w-screen items-center justify-center bg-black/62 p-3 backdrop-blur-sm sm:p-5"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="fade-up flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[24px] border p-4"
        style={{
          backgroundColor: 'var(--bg-card-solid)',
          borderColor: 'var(--border-card)',
          boxShadow: 'var(--shadow-menu)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Header */}
        <div className="mb-3 flex items-center gap-3">
          <FileTypeBadge name={file.name} mimeType={file.mimeType} size="md" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[14.5px] font-bold">{file.name}</div>
            <div className="truncate text-[11.5px] font-medium" style={{ color: 'var(--text-faint)' }}>
              {[meta.typeLabel, sizeLabel, file.subtitle].filter(Boolean).join(' · ')}
            </div>
          </div>
          {isHtmlPreviewable && (
            <div
              className="hidden shrink-0 items-center gap-0.5 rounded-lg p-0.5 sm:flex"
              style={{ backgroundColor: 'var(--bg-subtle)' }}
            >
              {(['preview', 'code'] as const).map((tab) => {
                const active = htmlTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setHtmlTab(tab)}
                    className="jv-focus flex h-7 items-center gap-1 rounded-md border-0 px-2.5 text-[11.5px] font-semibold"
                    style={{
                      backgroundColor: active ? 'var(--bg-card-solid)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {tab === 'preview' ? <Eye size={12} /> : <Code2 size={12} />}
                    <span className="capitalize">{tab}</span>
                  </button>
                );
              })}
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="jv-hover jv-focus flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-0 bg-transparent"
            style={{ color: 'var(--text-muted)' }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Mobile HTML Preview / Source toggle */}
        {isHtmlPreviewable && (
          <div
            className="mb-2.5 flex items-center gap-1 rounded-xl p-1 sm:hidden"
            style={{ backgroundColor: 'var(--bg-subtle)' }}
          >
            {(['preview', 'code'] as const).map((tab) => {
              const active = htmlTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setHtmlTab(tab)}
                  className="jv-focus flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border-0 text-[12px] font-semibold"
                  style={{
                    backgroundColor: active ? 'var(--bg-card-solid)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  {tab === 'preview' ? <Eye size={13} /> : <Code2 size={13} />}
                  <span className="capitalize">{tab === 'preview' ? 'Live preview' : 'Source code'}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Preview Stage */}
        <div
          className="min-h-0 flex-1 overflow-auto rounded-2xl border p-2"
          style={{
            borderColor: 'var(--border-soft)',
            backgroundColor: isHtmlPreviewable && htmlTab === 'preview' ? '#FFFFFF' : 'var(--bg-subtle)',
          }}
        >
          {isImagePreviewable ? (
            <img
              src={effectiveUrl}
              alt={file.name}
              onError={() => setImgFailed(true)}
              className="mx-auto max-h-[60dvh] rounded-xl bg-white object-contain"
            />
          ) : isHtmlPreviewable && htmlTab === 'preview' ? (
            <iframe
              title={`HTML preview of ${file.name}`}
              sandbox=""
              srcDoc={file.textContent}
              className="h-[54dvh] w-full rounded-xl border-0 bg-white"
            />
          ) : isPdfPreviewable ? (
            <div className="flex flex-col gap-2">
              <iframe
                title={`PDF preview of ${file.name}`}
                src={effectiveUrl}
                className="h-[54dvh] w-full rounded-xl border-0 bg-white"
              />
              <p className="px-1 text-center text-[11.5px]" style={{ color: 'var(--text-faint)' }}>
                If your mobile browser doesn’t display PDFs inline, tap Download to open it.
              </p>
            </div>
          ) : isAudioPreviewable ? (
            <div className="flex min-h-[160px] flex-col items-center justify-center gap-4 p-6">
              <FileTypeBadge name={file.name} mimeType={file.mimeType} size="lg" />
              <audio controls src={effectiveUrl} className="w-full max-w-md" />
            </div>
          ) : isVideoPreviewable ? (
            <video
              controls
              playsInline
              src={effectiveUrl}
              className="mx-auto max-h-[56dvh] w-full rounded-xl bg-black"
            />
          ) : hasText ? (
            <pre
              className="max-h-[56dvh] overflow-auto whitespace-pre-wrap p-3 font-mono text-[12.5px] leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {file.textContent}
            </pre>
          ) : (
            <div className="flex min-h-[200px] flex-col items-center justify-center px-6 py-8 text-center">
              <FileTypeBadge name={file.name} mimeType={file.mimeType} size="lg" />
              <div className="mt-4 text-[15px] font-semibold">{file.name}</div>
              <p
                className="mt-1.5 max-w-sm text-[12.5px] leading-relaxed"
                style={{ color: 'var(--text-muted)' }}
              >
                {file.kind === 'image'
                  ? 'Full image preview is only available during the session it was shared in.'
                  : `${meta.typeLabel}${sizeLabel ? ` (${sizeLabel})` : ''} attached cleanly. Inline preview isn’t available for this file format${canDownload ? ' — use Download to open it.' : '.'}`}
              </p>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          {file.conversationId && onJumpToChat && (
            <button
              type="button"
              onClick={() => {
                onJumpToChat(file.conversationId!);
                onClose();
              }}
              className="jv-hover jv-focus inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[12.5px] font-semibold"
              style={{
                backgroundColor: 'var(--bg-card-solid)',
                borderColor: 'var(--border-input)',
                color: 'var(--text-secondary)',
              }}
            >
              <ExternalLink size={13} />
              <span>Jump to chat</span>
            </button>
          )}
          {hasText && (
            <button
              type="button"
              onClick={handleCopy}
              className="jv-hover jv-focus inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[12.5px] font-semibold"
              style={{
                backgroundColor: 'var(--bg-card-solid)',
                borderColor: 'var(--border-input)',
                color: copied ? 'var(--status-ok-text)' : 'var(--text-secondary)',
              }}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              <span>{copied ? 'Copied' : 'Copy text'}</span>
            </button>
          )}
          {canDownload && (
            <button
              type="button"
              onClick={handleDownload}
              className="jv-press jv-focus inline-flex h-9 items-center gap-1.5 rounded-xl border-0 px-3.5 text-[12.5px] font-semibold text-white"
              style={{ backgroundColor: accentHex }}
            >
              <Download size={14} />
              <span>Download</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
