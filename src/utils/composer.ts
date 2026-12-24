import type { ChatAttachment } from '../types.ts';

export const MAX_CHAT_IMAGES = 4;
export const MAX_IMAGE_FILE_BYTES = 12 * 1024 * 1024;
export const MAX_RAW_IMAGE_FALLBACK_BYTES = 3.5 * 1024 * 1024;
export const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;

export const CHAT_FILE_ACCEPT =
  'image/*,text/*,.txt,.md,.json,.js,.jsx,.ts,.tsx,.py,.html,.css,.csv,.xml,.yaml,.yml,.sql,.log,.env,.sh,.java,.c,.cpp,.go,.rs';

const IMAGE_EXT_MIME_MAP: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  heic: 'image/heic',
  heif: 'image/heif',
  avif: 'image/avif',
  svg: 'image/svg+xml',
};

export interface EnterKeyDecisionInput {
  key: string;
  shiftKey: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  isMobileTouchDevice: boolean;
}

/**
 * Decides whether pressing a key inside the chat textarea should submit the message.
 * - On desktop keyboards: Enter sends, Shift+Enter inserts a newline.
 * - On mobile/touch devices: Enter inserts a newline; Ctrl/Cmd+Enter or the Send button sends.
 * - Always respects IME composition (Urdu/Hindi/CJK keyboards).
 */
export function shouldSubmitOnEnterKey(input: EnterKeyDecisionInput): boolean {
  if (input.key !== 'Enter') return false;
  if (input.isComposing) return false;
  if (input.shiftKey || input.altKey) return false;
  if (input.ctrlKey || input.metaKey) return true;
  if (input.isMobileTouchDevice) return false;
  return true;
}

/**
 * Detects phone/tablet touch environments where the virtual keyboard Return key should insert a newline.
 * Leaves desktop laptops (including touchscreen laptops with a fine mouse pointer) on Enter-to-send.
 */
export function detectMobileTouchComposer(env?: {
  coarsePointer?: boolean;
  noHover?: boolean;
  maxTouchPoints?: number;
  hasTouchEvent?: boolean;
  viewportWidth?: number;
  userAgent?: string;
}): boolean {
  const coarsePointer =
    env?.coarsePointer ??
    (typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(pointer: coarse)').matches));
  const noHover =
    env?.noHover ??
    (typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(hover: none)').matches));
  const maxTouchPoints =
    env?.maxTouchPoints ??
    (typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0);
  const hasTouchEvent =
    env?.hasTouchEvent ??
    (typeof window !== 'undefined' && 'ontouchstart' in window);
  const viewportWidth =
    env?.viewportWidth ??
    (typeof window !== 'undefined' ? window.innerWidth : 1024);
  const userAgent =
    env?.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : '');

  if (coarsePointer && noHover) return true;
  if (/Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(userAgent)) {
    return true;
  }
  if (viewportWidth < 768 && (hasTouchEvent || maxTouchPoints > 0 || coarsePointer)) {
    return true;
  }
  return false;
}

export function inferImageMimeType(fileName: string, reportedType?: string): string {
  const normalized = (reportedType || '').trim().toLowerCase();
  if (normalized.startsWith('image/')) return normalized;
  const dot = fileName.lastIndexOf('.');
  if (dot >= 0) {
    const ext = fileName.slice(dot + 1).toLowerCase();
    if (ext in IMAGE_EXT_MIME_MAP) return IMAGE_EXT_MIME_MAP[ext];
  }
  return 'image/jpeg';
}

export function isImageFileLike(file: { name: string; type?: string }): boolean {
  const mime = (file.type || '').trim().toLowerCase();
  if (mime.startsWith('image/')) return true;
  const dot = file.name.lastIndexOf('.');
  if (dot < 0) return false;
  const ext = file.name.slice(dot + 1).toLowerCase();
  return ext in IMAGE_EXT_MIME_MAP;
}

export function isLikelyBinaryText(sample: string): boolean {
  if (!sample) return false;
  const len = Math.min(sample.length, 1024);
  let suspicious = 0;
  for (let i = 0; i < len; i++) {
    const code = sample.charCodeAt(i);
    if (code === 0 || (code < 9 && code > 0) || (code > 13 && code < 32)) {
      suspicious += 1;
    }
  }
  return suspicious / len > 0.08;
}

/**
 * Extracts embedded data:image/... URLs safely from pasted HTML (ignores remote http/https URLs).
 */
export function extractDataImageUrlsFromHtml(html: string): string[] {
  if (!html || !html.includes('data:image/')) return [];
  const urls: string[] = [];
  const seen = new Set<string>();
  const re = /src\s*=\s*["'](data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const cleaned = match[1].replace(/\s+/g, '');
    if (!seen.has(cleaned)) {
      seen.add(cleaned);
      urls.push(cleaned);
    }
  }
  return urls;
}

export interface ClipboardItemLike {
  kind: string;
  type: string;
  getAsFile: () => File | null;
}

export interface ClipboardDataLike {
  items?: ArrayLike<ClipboardItemLike> | null;
  files?: ArrayLike<File> | null;
  getData?: (format: string) => string;
}

/**
 * Collects pasted image File objects (from clipboardData.items AND clipboardData.files)
 * without duplicating entries, plus any embedded data:image URLs in pasted HTML.
 */
export function extractPastedImagesFromDataTransfer(data: ClipboardDataLike | null | undefined): {
  files: File[];
  dataUrls: string[];
} {
  if (!data) return { files: [], dataUrls: [] };

  const files: File[] = [];
  const seenSignatures = new Set<string>();

  const pushFile = (file: File | null | undefined, fallbackType = '') => {
    if (!file) return;
    const effectiveType = file.type || fallbackType;
    if (!isImageFileLike({ name: file.name || '', type: effectiveType })) return;
    // Do NOT include lastModified because Chromium often stamps items.getAsFile() and files[]
    // a millisecond apart for the same copied image.
    const normalizedName = (file.name || '').trim().toLowerCase();
    const sig = `${file.size}|${effectiveType}|${normalizedName === 'image.png' || normalizedName === 'blob' ? '' : normalizedName}`;
    if (seenSignatures.has(sig)) return;
    seenSignatures.add(sig);
    if (!file.type && effectiveType && typeof File !== 'undefined') {
      try {
        files.push(new File([file], file.name || 'pasted-image.png', { type: effectiveType }));
        return;
      } catch {
        // Fallback to raw file below
      }
    }
    files.push(file);
  };

  if (data.items) {
    for (let i = 0; i < data.items.length; i++) {
      const item = data.items[i];
      if (!item) continue;
      if (item.kind === 'file' || (item.type && item.type.toLowerCase().startsWith('image/'))) {
        try {
          pushFile(item.getAsFile(), item.type || '');
        } catch {
          // Ignore unreadable clipboard items
        }
      }
    }
  }

  // Only inspect clipboardData.files when items did not yield any image files
  // (items and files are two views of the same clipboard payload in browsers).
  if (files.length === 0 && data.files) {
    for (let i = 0; i < data.files.length; i++) {
      pushFile(data.files[i]);
    }
  }

  let dataUrls: string[] = [];
  if (files.length === 0 && typeof data.getData === 'function') {
    const html = data.getData('text/html') || '';
    dataUrls = extractDataImageUrlsFromHtml(html);
    if (dataUrls.length === 0) {
      const plain = (data.getData('text/plain') || '').trim();
      if (/^data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/.test(plain)) {
        dataUrls = [plain];
      }
    }
  }

  return { files, dataUrls };
}

export function buildImageAttachmentFromDataUrl(
  dataUrl: string,
  name?: string,
  fallbackMime = 'image/png',
): ChatAttachment | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  const headerMatch = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/i);
  const mimeType = headerMatch ? headerMatch[1].toLowerCase() : fallbackMime;
  const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg').replace('svg+xml', 'svg') || 'png';
  return {
    id: `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'image',
    name: name && name.trim() ? name.trim() : `Pasted-image.${ext}`,
    mimeType,
    dataUrl,
  };
}

export type CameraFlashMode = 'off' | 'on' | 'auto';
export type CameraFacingMode = 'environment' | 'user';

export function cycleFlashMode(current: CameraFlashMode): CameraFlashMode {
  if (current === 'off') return 'on';
  if (current === 'on') return 'auto';
  return 'off';
}

export function toggleCameraFacing(current: CameraFacingMode): CameraFacingMode {
  return current === 'environment' ? 'user' : 'environment';
}

/**
 * Computes the centered source crop rectangle when applying digital zoom
 * to a live video frame, preserving the source aspect ratio.
 */
export function computeCameraCropRect(
  sourceWidth: number,
  sourceHeight: number,
  digitalZoom = 1,
): { sx: number; sy: number; sw: number; sh: number } {
  const safeW = Math.max(1, sourceWidth);
  const safeH = Math.max(1, sourceHeight);
  const zoom = Math.max(1, Math.min(digitalZoom, 4));
  const sw = safeW / zoom;
  const sh = safeH / zoom;
  return {
    sx: (safeW - sw) / 2,
    sy: (safeH - sh) / 2,
    sw,
    sh,
  };
}

