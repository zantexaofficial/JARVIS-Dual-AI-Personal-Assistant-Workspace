import type { ChatAttachment, ChatMessage } from '../types.ts';
import { buildModelPromptWithAttachments } from './fileTypes.ts';

/**
 * Resolves the WebSocket proxy URL for `/api/live`, ensuring native Capacitor
 * Android builds (which run on https://localhost) connect to the production host
 * rather than wss://localhost/api/live.
 */
export function resolveLiveProxyWsUrl(
  apiBaseUrl: string,
  loc?: { protocol?: string; host?: string; hostname?: string },
): string | null {
  const cleanedBase = (apiBaseUrl || '').trim().replace(/\/+$/, '');
  if (cleanedBase) {
    try {
      const parsed = new URL(cleanedBase);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/api/live`;
    } catch {
      return null;
    }
  }

  const host = (loc?.host || '').trim();
  if (!host) return null;
  const hostname = (loc?.hostname || host.split(':')[0] || '').toLowerCase();
  // Vercel static/serverless deployments don't host long-lived WebSocket upgrades at /api/live
  if (hostname.endsWith('.vercel.app')) return null;

  const wsProto = loc?.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${host}/api/live`;
}

export function floatTo16BitPcmBase64(input: Float32Array): string {
  const pcm = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64PcmToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function formatConversationLiveHistory(messages: ChatMessage[], limit = 8): string {
  return messages
    .slice(-limit)
    .map((m) => {
      const attSummary =
        Array.isArray(m.attachments) && m.attachments.length > 0
          ? ` [${m.attachments
              .map((a) => `${a.kind === 'image' ? 'Image' : 'File'}: ${a.name}`)
              .join(', ')}]`
          : '';
      return `${m.role === 'user' ? 'User' : (m.assistantId || 'jarvis').toUpperCase()}: ${m.content.slice(0, 260)}${attSummary}`;
    })
    .join('\n');
}

export function smoothAudioEnergy(
  prev: number,
  target: number,
  attack = 0.28,
  release = 0.12,
): number {
  const clampedTarget = Math.max(0, Math.min(1, target));
  const clampedPrev = Math.max(0, Math.min(1, prev));
  const rate = clampedTarget > clampedPrev ? attack : release;
  return clampedPrev + (clampedTarget - clampedPrev) * rate;
}

export interface PreparedLiveTurnInput {
  displayText: string;
  modelPrompt: string;
  images: Array<{ data: string; mimeType: string }>;
  hasMedia: boolean;
}

export function prepareLiveTurnInput(
  rawText: string,
  attachments?: ChatAttachment[],
): PreparedLiveTurnInput {
  const clean = (rawText || '').trim();
  const list = attachments ?? [];
  const hasMedia = list.length > 0;
  const imageAtts = list.filter((a) => a.kind === 'image' && typeof a.dataUrl === 'string');
  const images = imageAtts
    .slice(0, 4)
    .map((a) => {
      const dataUrl = a.dataUrl || '';
      const commaIdx = dataUrl.indexOf(',');
      const rawData = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
      return { data: rawData, mimeType: a.mimeType || 'image/jpeg' };
    })
    .filter((img) => img.data.length > 0);

  const displayText =
    clean ||
    (imageAtts.length > 0 && list.length === imageAtts.length
      ? imageAtts.length === 1
        ? 'Look at this photo'
        : 'Look at these photos'
      : hasMedia
        ? 'Review attached files'
        : '');

  const modelPrompt = buildModelPromptWithAttachments(displayText, list);
  return {
    displayText,
    modelPrompt,
    images,
    hasMedia,
  };
}
