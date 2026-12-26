import type { AssistantId } from '../types.ts';
import { ASSISTANT_PROFILES } from './assistant.ts';

export type PreviewFocusMode = 'both' | AssistantId;

export interface VoicePreviewTurn {
  id: string;
  assistantId: AssistantId;
  voice: string;
  focusMode: PreviewFocusMode;
  captionText: string;
  spokenText: string;
  fallbackPitch: number;
}

export const VOICE_PREVIEW_TURNS: readonly VoicePreviewTurn[] = [
  {
    id: 'hania-intro',
    assistantId: 'hania',
    voice: ASSISTANT_PROFILES.hania.defaultVoice, // 'Kore'
    focusMode: 'hania',
    captionText: '“Hania: Natural voice, writing & shared memory.”',
    spokenText:
      'Hi! I am Hania. I power natural voice conversations, creative writing, and your shared personal memory.',
    fallbackPitch: 1.15,
  },
  {
    id: 'jarvis-intro',
    assistantId: 'jarvis',
    voice: ASSISTANT_PROFILES.jarvis.defaultVoice, // 'Charon'
    focusMode: 'jarvis',
    captionText: '“Jarvis: Engineering, live IDE & real-time research.”',
    spokenText:
      'Hello, I am Jarvis. I engineer live code projects, track your reminders, and verify real-time answers.',
    fallbackPitch: 0.9,
  },
  {
    id: 'dual-bilingual',
    assistantId: 'hania',
    voice: ASSISTANT_PROFILES.hania.defaultVoice, // 'Kore'
    focusMode: 'both',
    captionText: '“Dual Sync: English, Urdu & Roman Urdu active.”',
    spokenText:
      'Assalam-o-Alaikum! Main Hania hoon. English, Urdu, aur Roman Urdu mein Jarvis aur main hamesha ready hain.',
    fallbackPitch: 1.12,
  },
];

/**
 * Orders the preview sequence so clicking "Try Voice Preview" starts with
 * whichever persona the user is currently inspecting (or Hania -> Jarvis -> Dual).
 */
export function buildVoicePreviewSequence(
  preferredMode: PreviewFocusMode = 'both',
): VoicePreviewTurn[] {
  if (preferredMode === 'jarvis') {
    return [
      VOICE_PREVIEW_TURNS[1],
      VOICE_PREVIEW_TURNS[0],
      VOICE_PREVIEW_TURNS[2],
    ];
  }
  return [...VOICE_PREVIEW_TURNS];
}

export function buildTtsCacheKey(
  assistantId: AssistantId,
  voice: string,
  text: string,
): string {
  return `${assistantId}:${voice}:${text.trim()}`;
}

export interface FetchPreviewTtsResult {
  audioBase64: string | null;
  fromCache: boolean;
  fallbackToBrowser: boolean;
}

export async function fetchPreviewTtsAudio(options: {
  turn: VoicePreviewTurn;
  cache: Map<string, string>;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
}): Promise<FetchPreviewTtsResult> {
  const { turn, cache, signal, fetcher = fetch } = options;
  const key = buildTtsCacheKey(turn.assistantId, turn.voice, turn.spokenText);
  const cached = cache.get(key);
  if (cached) {
    return { audioBase64: cached, fromCache: true, fallbackToBrowser: false };
  }

  try {
    const resp = await fetcher('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: turn.spokenText,
        assistantId: turn.assistantId,
        voice: turn.voice,
      }),
      signal,
    });

    if (!resp.ok) {
      return { audioBase64: null, fromCache: false, fallbackToBrowser: true };
    }

    const data = (await resp.json()) as {
      audioBase64?: string | null;
      fallback?: string | null;
    };

    if (typeof data.audioBase64 === 'string' && data.audioBase64.length > 0) {
      cache.set(key, data.audioBase64);
      return {
        audioBase64: data.audioBase64,
        fromCache: false,
        fallbackToBrowser: false,
      };
    }

    return { audioBase64: null, fromCache: false, fallbackToBrowser: true };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    return { audioBase64: null, fromCache: false, fallbackToBrowser: true };
  }
}
