export type ScannedPayloadKind = 'url' | 'wifi' | 'phone' | 'email' | 'payment' | 'product' | 'text';

export interface ClassifiedScannedPayload {
  kind: ScannedPayloadKind;
  rawValue: string;
  format: string;
  formatLabel: string;
  displayValue: string;
  safeHref: string | null;
  wifiSsid?: string;
}

export interface LensCropRegion {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  normX: number;
  normY: number;
  quadrantLabel: string;
}

const FORMAT_LABELS: Record<string, string> = {
  qr_code: 'QR Code',
  ean_13: 'EAN-13 Barcode',
  ean_8: 'EAN-8 Barcode',
  upc_a: 'UPC-A Barcode',
  upc_e: 'UPC-E Barcode',
  code_128: 'Code-128 Barcode',
  code_39: 'Code-39 Barcode',
  code_93: 'Code-93 Barcode',
  data_matrix: 'Data Matrix',
  aztec: 'Aztec Code',
  pdf417: 'PDF417 Code',
  itf: 'ITF Barcode',
  codabar: 'Codabar',
};

export function formatBarcodeKindLabel(format?: string): string {
  const key = (format || 'qr_code').trim().toLowerCase();
  return FORMAT_LABELS[key] || (key.includes('qr') ? 'QR Code' : 'Barcode');
}

export function sanitizeScannableUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const candidate = /^www\./i.test(trimmed) ? `https://${trimmed}` : trimmed;
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function parseWifiQrPayload(raw: string): { ssid: string; security?: string } | null {
  if (!/^WIFI:/i.test(raw)) return null;
  const ssidMatch = raw.match(/(?:^|[;:])S:([^;]*)/i);
  const typeMatch = raw.match(/(?:^|[;:])T:([^;]*)/i);
  const ssid = (ssidMatch?.[1] || '').trim();
  if (!ssid) return null;
  return {
    ssid,
    security: (typeMatch?.[1] || '').trim() || undefined,
  };
}

export function classifyScannedPayload(
  rawValue: string,
  format = 'qr_code',
): ClassifiedScannedPayload {
  const cleaned = (rawValue || '').trim();
  const normFormat = (format || 'qr_code').trim().toLowerCase();
  const formatLabel = formatBarcodeKindLabel(normFormat);

  const safeHref = sanitizeScannableUrl(cleaned);
  if (safeHref) {
    return {
      kind: 'url',
      rawValue: cleaned,
      format: normFormat,
      formatLabel,
      displayValue: cleaned.replace(/^https?:\/\//i, ''),
      safeHref,
    };
  }

  const wifi = parseWifiQrPayload(cleaned);
  if (wifi) {
    return {
      kind: 'wifi',
      rawValue: cleaned,
      format: normFormat,
      formatLabel,
      displayValue: `Wi-Fi: ${wifi.ssid}${wifi.security ? ` (${wifi.security})` : ''}`,
      safeHref: null,
      wifiSsid: wifi.ssid,
    };
  }

  if (/^(upi:\/\/|000201)/i.test(cleaned)) {
    return {
      kind: 'payment',
      rawValue: cleaned,
      format: normFormat,
      formatLabel,
      displayValue: cleaned.length > 48 ? `${cleaned.slice(0, 45)}…` : cleaned,
      safeHref: null,
    };
  }

  if (/^tel:/i.test(cleaned)) {
    return {
      kind: 'phone',
      rawValue: cleaned,
      format: normFormat,
      formatLabel,
      displayValue: cleaned.replace(/^tel:/i, ''),
      safeHref: null,
    };
  }

  if (
    normFormat !== 'qr_code' &&
    /^[A-Za-z0-9\-]{5,24}$/.test(cleaned)
  ) {
    return {
      kind: 'product',
      rawValue: cleaned,
      format: normFormat,
      formatLabel,
      displayValue: `${formatLabel}: ${cleaned}`,
      safeHref: null,
    };
  }

  if (/^\+?[0-9][0-9\-\s()]{6,18}$/.test(cleaned)) {
    return {
      kind: 'phone',
      rawValue: cleaned,
      format: normFormat,
      formatLabel,
      displayValue: cleaned,
      safeHref: null,
    };
  }

  if (/^mailto:/i.test(cleaned) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
    return {
      kind: 'email',
      rawValue: cleaned,
      format: normFormat,
      formatLabel,
      displayValue: cleaned.replace(/^mailto:/i, ''),
      safeHref: null,
    };
  }

  return {
    kind: 'text',
    rawValue: cleaned,
    format: normFormat,
    formatLabel,
    displayValue: cleaned.length > 64 ? `${cleaned.slice(0, 61)}…` : cleaned,
    safeHref: null,
  };
}

/**
 * Computes the video source crop rectangle centered on a Google Lens tap/click point.
 * When `mirrored` is true (front selfie camera displayed mirrored), X is flipped so the crop
 * matches the exact object the user visually tapped on screen.
 */
export function computeLensTapCrop(
  videoWidth: number,
  videoHeight: number,
  tapNormX: number,
  tapNormY: number,
  mirrored = false,
  cropScale = 0.44,
): LensCropRegion {
  const safeW = Math.max(1, Math.round(videoWidth));
  const safeH = Math.max(1, Math.round(videoHeight));
  const clampedX = Math.max(0, Math.min(1, tapNormX));
  const clampedY = Math.max(0, Math.min(1, tapNormY));
  const sourceNormX = mirrored ? 1 - clampedX : clampedX;
  const clampedScale = Math.max(0.25, Math.min(0.85, cropScale));

  const sw = Math.max(1, Math.round(safeW * clampedScale));
  const sh = Math.max(1, Math.round(safeH * clampedScale));

  const centerX = sourceNormX * safeW;
  const centerY = clampedY * safeH;
  const sx = Math.max(0, Math.min(safeW - sw, Math.round(centerX - sw / 2)));
  const sy = Math.max(0, Math.min(safeH - sh, Math.round(centerY - sh / 2)));

  const horiz = clampedX < 0.35 ? 'left' : clampedX > 0.65 ? 'right' : 'center';
  const vert = clampedY < 0.35 ? 'top' : clampedY > 0.65 ? 'bottom' : 'middle';
  const quadrantLabel = horiz === 'center' && vert === 'middle' ? 'center' : `${vert}-${horiz}`;

  return {
    sx,
    sy,
    sw,
    sh,
    normX: clampedX,
    normY: clampedY,
    quadrantLabel,
  };
}

export function buildLensFocusPrompt(options: {
  quadrantLabel: string;
  barcode?: ClassifiedScannedPayload | null;
  customQuestion?: string;
}): string {
  const custom = (options.customQuestion || '').trim();
  const qrNote = options.barcode
    ? ` Detected ${options.barcode.formatLabel} payload: "${options.barcode.rawValue}".`
    : '';

  if (custom) {
    return `${custom}${qrNote} Focus carefully on the tapped area (${options.quadrantLabel}) and answer clearly.`;
  }

  if (options.barcode) {
    return `Analyze the ${options.quadrantLabel} region of my camera view and explain this scanned ${options.barcode.formatLabel} ("${options.barcode.rawValue}") concisely — tell me what it is, whether it looks safe/legit, and read any surrounding text or product details.`;
  }

  return `Google Lens focus check: Look closely at the tapped region (${options.quadrantLabel}) shown in the zoomed crop and full camera view. Identify what I pointed at, extract/read any visible text, labels, codes, or details, and explain it clearly and concisely.`;
}

export function shouldStreamLiveVideoFrame(options: {
  visionActive: boolean;
  streamReady: boolean;
  conn: string;
  tabHidden: boolean;
  lastSentAt: number;
  now: number;
  intervalMs?: number;
}): boolean {
  if (!options.visionActive || !options.streamReady || options.tabHidden) return false;
  if (options.conn !== 'live') return false;
  const interval = Math.max(800, options.intervalMs ?? 1200);
  return options.now - options.lastSentAt >= interval;
}

export function formatVisionReplySnippet(raw: string | undefined, maxChars = 190): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/```[a-z0-9_-]*\s*/gi, ' ')
    .replace(/```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars - 1).trimEnd()}…`;
}
