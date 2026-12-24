import type { ChatAttachment } from '../types.ts';

export const MAX_CHAT_FILES = 6;
export const MAX_GENERIC_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_INLINE_DATAURL_BYTES = 2 * 1024 * 1024;
export const MAX_FILE_TEXT_CHARS = 12000;

export type FileCategory =
  | 'image'
  | 'pdf'
  | 'html'
  | 'code'
  | 'data'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'archive'
  | 'audio'
  | 'video'
  | 'text'
  | 'generic';

export type FilePreviewKind = 'image' | 'html' | 'pdf' | 'code' | 'audio' | 'video' | 'none';

export interface FileVisualMeta {
  category: FileCategory;
  ext: string;
  typeLabel: string;
  accentHex: string;
  softBg: string;
  previewKind: FilePreviewKind;
  isTextReadable: boolean;
}

const TEXT_READABLE_EXTS = new Set([
  'html', 'htm', 'xhtml', 'xml', 'svg',
  'css', 'scss', 'sass', 'less',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx',
  'json', 'jsonc', 'json5', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'env',
  'md', 'mdx', 'markdown', 'txt', 'log', 'csv', 'tsv', 'rtf',
  'py', 'pyw', 'rb', 'php', 'java', 'kt', 'kts', 'swift', 'go', 'rs',
  'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'sql', 'graphql', 'gql',
  'sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd', 'dockerfile', 'makefile',
  'vue', 'svelte', 'astro', 'prisma', 'gitignore', 'editorconfig',
]);

const IMAGE_EXTS = new Set([
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'heic', 'heif', 'avif', 'ico', 'tiff', 'tif', 'svg',
]);

const HTML_EXTS = new Set(['html', 'htm', 'xhtml']);

const CODE_EXT_LABELS: Record<string, { label: string; color: string; bg: string }> = {
  css: { label: 'CSS Stylesheet', color: '#2563EB', bg: 'rgba(37, 99, 235, 0.14)' },
  scss: { label: 'SCSS Stylesheet', color: '#DB2777', bg: 'rgba(219, 39, 119, 0.14)' },
  sass: { label: 'Sass Stylesheet', color: '#DB2777', bg: 'rgba(219, 39, 119, 0.14)' },
  less: { label: 'Less Stylesheet', color: '#2563EB', bg: 'rgba(37, 99, 235, 0.14)' },
  js: { label: 'JavaScript', color: '#B45309', bg: 'rgba(217, 119, 6, 0.15)' },
  mjs: { label: 'JavaScript Module', color: '#B45309', bg: 'rgba(217, 119, 6, 0.15)' },
  cjs: { label: 'CommonJS File', color: '#B45309', bg: 'rgba(217, 119, 6, 0.15)' },
  jsx: { label: 'React JSX', color: '#0284C7', bg: 'rgba(2, 132, 199, 0.14)' },
  ts: { label: 'TypeScript', color: '#2563EB', bg: 'rgba(37, 99, 235, 0.14)' },
  mts: { label: 'TypeScript Module', color: '#2563EB', bg: 'rgba(37, 99, 235, 0.14)' },
  cts: { label: 'TypeScript Module', color: '#2563EB', bg: 'rgba(37, 99, 235, 0.14)' },
  tsx: { label: 'React TSX', color: '#2563EB', bg: 'rgba(37, 99, 235, 0.14)' },
  py: { label: 'Python Script', color: '#2B6CB0', bg: 'rgba(43, 108, 176, 0.14)' },
  java: { label: 'Java Source', color: '#C2410C', bg: 'rgba(194, 65, 12, 0.14)' },
  kt: { label: 'Kotlin Source', color: '#7C3AED', bg: 'rgba(124, 58, 237, 0.14)' },
  php: { label: 'PHP Script', color: '#4F46E5', bg: 'rgba(79, 70, 229, 0.14)' },
  rb: { label: 'Ruby Script', color: '#BE123C', bg: 'rgba(190, 18, 60, 0.14)' },
  go: { label: 'Go Source', color: '#0891B2', bg: 'rgba(8, 145, 178, 0.14)' },
  rs: { label: 'Rust Source', color: '#9A3412', bg: 'rgba(154, 52, 18, 0.14)' },
  c: { label: 'C Source', color: '#475569', bg: 'rgba(71, 85, 105, 0.15)' },
  cpp: { label: 'C++ Source', color: '#2563EB', bg: 'rgba(37, 99, 235, 0.14)' },
  cs: { label: 'C# Source', color: '#7C3AED', bg: 'rgba(124, 58, 237, 0.14)' },
  swift: { label: 'Swift Source', color: '#EA580C', bg: 'rgba(234, 88, 12, 0.14)' },
  sql: { label: 'SQL Query', color: '#0D9488', bg: 'rgba(13, 148, 136, 0.14)' },
  sh: { label: 'Shell Script', color: '#334155', bg: 'rgba(51, 65, 85, 0.15)' },
  bash: { label: 'Bash Script', color: '#334155', bg: 'rgba(51, 65, 85, 0.15)' },
  vue: { label: 'Vue Component', color: '#059669', bg: 'rgba(5, 150, 105, 0.14)' },
  svelte: { label: 'Svelte Component', color: '#EA580C', bg: 'rgba(234, 88, 12, 0.14)' },
};

const DATA_EXTS = new Set(['json', 'jsonc', 'json5', 'xml', 'yaml', 'yml', 'toml', 'ini', 'env', 'graphql', 'gql', 'prisma']);
const DOC_EXTS = new Set(['doc', 'docx', 'odt', 'rtf', 'pages']);
const SHEET_EXTS = new Set(['xls', 'xlsx', 'ods', 'csv', 'tsv', 'numbers']);
const SLIDE_EXTS = new Set(['ppt', 'pptx', 'odp', 'key']);
const ARCHIVE_EXTS = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'tgz']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus', 'wma', 'amr']);
const VIDEO_EXTS = new Set(['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v', '3gp', 'wmv', 'flv']);
const TEXT_EXTS = new Set(['txt', 'md', 'mdx', 'markdown', 'log']);

export function getFileExtension(fileName: string): string {
  const clean = (fileName || '').trim();
  const base = clean.split(/[\\/]/).pop() || clean;
  const dot = base.lastIndexOf('.');
  if (dot <= 0 && base.startsWith('.')) {
    return base.slice(1).toLowerCase();
  }
  if (dot < 0 || dot === base.length - 1) return '';
  return base.slice(dot + 1).toLowerCase();
}

export function formatFileSize(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function isTextReadableFile(fileName: string, mimeType?: string): boolean {
  const ext = getFileExtension(fileName);
  if (ext && TEXT_READABLE_EXTS.has(ext)) return true;
  const mime = (mimeType || '').trim().toLowerCase();
  if (!mime) return false;
  if (mime.startsWith('text/')) return true;
  if (
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript' ||
    mime === 'application/typescript' ||
    mime === 'application/x-javascript' ||
    mime === 'application/x-yaml' ||
    mime === 'application/sql' ||
    mime === 'application/x-sh' ||
    mime.endsWith('+json') ||
    mime.endsWith('+xml')
  ) {
    return true;
  }
  return false;
}

export function classifyFileAttachment(fileName: string, mimeType?: string): FileVisualMeta {
  const ext = getFileExtension(fileName);
  const mime = (mimeType || '').trim().toLowerCase();
  const displayExt = (ext || mime.split('/')[1]?.split('+')[0] || 'FILE').toUpperCase().slice(0, 6);

  if (HTML_EXTS.has(ext) || mime === 'text/html' || mime === 'application/xhtml+xml') {
    return {
      category: 'html',
      ext: ext ? ext.toUpperCase() : 'HTML',
      typeLabel: 'HTML Document',
      accentHex: '#E44D26',
      softBg: 'rgba(228, 77, 38, 0.14)',
      previewKind: 'html',
      isTextReadable: true,
    };
  }

  if (ext === 'pdf' || mime === 'application/pdf') {
    return {
      category: 'pdf',
      ext: 'PDF',
      typeLabel: 'PDF Document',
      accentHex: '#DC2626',
      softBg: 'rgba(220, 38, 38, 0.14)',
      previewKind: 'pdf',
      isTextReadable: false,
    };
  }

  if (mime.startsWith('image/') || IMAGE_EXTS.has(ext)) {
    return {
      category: 'image',
      ext: displayExt === 'SVG+XML' ? 'SVG' : displayExt,
      typeLabel: ext === 'svg' ? 'SVG Vector' : 'Image',
      accentHex: '#059669',
      softBg: 'rgba(5, 150, 105, 0.14)',
      previewKind: 'image',
      isTextReadable: ext === 'svg',
    };
  }

  if (ext in CODE_EXT_LABELS) {
    const info = CODE_EXT_LABELS[ext];
    return {
      category: 'code',
      ext: displayExt,
      typeLabel: info.label,
      accentHex: info.color,
      softBg: info.bg,
      previewKind: 'code',
      isTextReadable: true,
    };
  }

  if (DATA_EXTS.has(ext) || mime === 'application/json' || mime === 'application/xml' || mime.endsWith('+json')) {
    return {
      category: 'data',
      ext: displayExt,
      typeLabel: ext === 'json' || mime.includes('json') ? 'JSON Data' : ext === 'xml' ? 'XML File' : ext === 'yaml' || ext === 'yml' ? 'YAML Config' : 'Data File',
      accentHex: '#D97706',
      softBg: 'rgba(217, 119, 6, 0.14)',
      previewKind: 'code',
      isTextReadable: true,
    };
  }

  if (SHEET_EXTS.has(ext) || mime.includes('spreadsheet') || mime.includes('excel') || mime === 'text/csv') {
    const readable = ext === 'csv' || ext === 'tsv' || mime === 'text/csv';
    return {
      category: 'spreadsheet',
      ext: displayExt,
      typeLabel: ext === 'csv' ? 'CSV Sheet' : 'Spreadsheet',
      accentHex: '#16A34A',
      softBg: 'rgba(22, 163, 74, 0.14)',
      previewKind: readable ? 'code' : 'none',
      isTextReadable: readable,
    };
  }

  if (DOC_EXTS.has(ext) || mime.includes('wordprocessingml') || mime === 'application/msword') {
    return {
      category: 'document',
      ext: displayExt,
      typeLabel: 'Word Document',
      accentHex: '#2563EB',
      softBg: 'rgba(37, 99, 235, 0.14)',
      previewKind: ext === 'rtf' ? 'code' : 'none',
      isTextReadable: ext === 'rtf',
    };
  }

  if (SLIDE_EXTS.has(ext) || mime.includes('presentationml') || mime === 'application/vnd.ms-powerpoint') {
    return {
      category: 'presentation',
      ext: displayExt,
      typeLabel: 'Presentation',
      accentHex: '#EA580C',
      softBg: 'rgba(234, 88, 12, 0.14)',
      previewKind: 'none',
      isTextReadable: false,
    };
  }

  if (ARCHIVE_EXTS.has(ext) || mime.includes('zip') || mime.includes('rar') || mime.includes('7z') || mime.includes('compressed') || mime.includes('tar')) {
    return {
      category: 'archive',
      ext: displayExt,
      typeLabel: 'Archive',
      accentHex: '#7C3AED',
      softBg: 'rgba(124, 58, 237, 0.14)',
      previewKind: 'none',
      isTextReadable: false,
    };
  }

  if (AUDIO_EXTS.has(ext) || mime.startsWith('audio/')) {
    return {
      category: 'audio',
      ext: displayExt,
      typeLabel: 'Audio File',
      accentHex: '#DB2777',
      softBg: 'rgba(219, 39, 119, 0.14)',
      previewKind: 'audio',
      isTextReadable: false,
    };
  }

  if (VIDEO_EXTS.has(ext) || mime.startsWith('video/')) {
    return {
      category: 'video',
      ext: displayExt,
      typeLabel: 'Video File',
      accentHex: '#4F46E5',
      softBg: 'rgba(79, 70, 229, 0.14)',
      previewKind: 'video',
      isTextReadable: false,
    };
  }

  if (TEXT_EXTS.has(ext) || mime.startsWith('text/')) {
    return {
      category: 'text',
      ext: displayExt === 'PLAIN' ? 'TXT' : displayExt,
      typeLabel: ext === 'md' || ext === 'markdown' ? 'Markdown' : 'Text Document',
      accentHex: '#6B5444',
      softBg: 'rgba(107, 84, 68, 0.14)',
      previewKind: 'code',
      isTextReadable: true,
    };
  }

  return {
    category: 'generic',
    ext: displayExt,
    typeLabel: 'File',
    accentHex: '#64748B',
    softBg: 'rgba(100, 116, 139, 0.14)',
    previewKind: 'none',
    isTextReadable: false,
  };
}

/**
 * Separates legacy messages that had `[Attached file: name]\n```...````
 * appended inside msg.content so old chats render cleanly in the new ChatGPT-style UI.
 */
export function splitLegacyAttachmentText(content: string): {
  text: string;
  legacyFile: { name: string; textContent: string } | null;
} {
  const safe = typeof content === 'string' ? content : '';
  const match = safe.match(/\n\n\[Attached file:\s*([^\]]+)\]\n```(?:\w+)?\n([\s\S]*?)```$/);
  if (!match) return { text: safe, legacyFile: null };
  return {
    text: safe.slice(0, match.index).trim(),
    legacyFile: {
      name: match[1].trim(),
      textContent: match[2],
    },
  };
}

/**
 * Enriches the prompt sent to the AI model with attached file contents/metadata
 * WITHOUT polluting the user's visible chat message bubble.
 */
export function buildModelPromptWithAttachments(
  userText: string,
  attachments?: ChatAttachment[],
): string {
  const trimmed = (userText || '').trim();
  const list = attachments ?? [];
  const fileAtts = list.filter((a) => a.kind === 'file');
  const imageAtts = list.filter((a) => a.kind === 'image');

  if (fileAtts.length === 0) {
    if (trimmed) return trimmed;
    if (imageAtts.length > 0) return 'Please describe or help with the attached image(s).';
    return '';
  }

  const header =
    trimmed ||
    `Please inspect the attached file${fileAtts.length > 1 ? 's' : ''} (${fileAtts.map((f) => f.name).join(', ')}).`;

  const sections = fileAtts.map((file) => {
    const meta = classifyFileAttachment(file.name, file.mimeType);
    const sizeLabel = formatFileSize(file.sizeBytes);
    const metaLine = `${file.name} (${meta.typeLabel}${sizeLabel ? `, ${sizeLabel}` : ''})`;
    if (typeof file.textContent === 'string' && file.textContent.trim().length > 0) {
      return `[Attached file: ${metaLine}]\n\`\`\`${meta.ext.toLowerCase()}\n${file.textContent.slice(0, 8000)}\n\`\`\``;
    }
    return `[Attached binary file: ${metaLine} — raw contents are not available in plain text; acknowledge the file and explain what you can help with or ask for pasted text/screenshots if needed.]`;
  });

  return `${header}\n\n${sections.join('\n\n')}`;
}

/**
 * Compact representation of past conversation turns for multi-turn AI context
 * so follow-up questions remember previously attached files.
 */
export function buildCompactHistoryContent(
  content: string,
  attachments?: ChatAttachment[],
): string {
  const trimmed = (content || '').trim();
  const fileAtts = (attachments ?? []).filter((a) => a.kind === 'file');
  if (fileAtts.length === 0) return trimmed;
  const note = fileAtts
    .map((f) => `[Attached file: ${f.name}]`)
    .join(' ');
  return trimmed ? `${trimmed}\n${note}` : note;
}
