import type { AssistantId } from '../types.ts';
import { ASSISTANT_PROFILES } from './assistant.ts';
import { apiUrl } from './appRelease.ts';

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
    spokenText: 'Hi, I am Hania. Ready for natural voice, writing, and shared memory.',
    fallbackPitch: 1.15,
  },
  {
    id: 'jarvis-intro',
    assistantId: 'jarvis',
    voice: ASSISTANT_PROFILES.jarvis.defaultVoice, // 'Charon'
    focusMode: 'jarvis',
    captionText: '“Jarvis: Engineering, live IDE & real-time research.”',
    spokenText: 'Hello, I am Jarvis. Ready for code, tasks, and live research.',
    fallbackPitch: 0.9,
  },
  {
    id: 'dual-bilingual',
    assistantId: 'hania',
    voice: ASSISTANT_PROFILES.hania.defaultVoice, // 'Kore'
    focusMode: 'both',
    captionText: '“Dual Sync: English, Urdu & Roman Urdu active.”',
    spokenText: 'Assalam-o-Alaikum! English, Urdu, aur Roman Urdu mein hum dono ready hain.',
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

function createAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(createAbortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(createAbortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

export async function fetchPreviewTtsAudio(options: {
  turn: VoicePreviewTurn;
  cache: Map<string, string>;
  inFlight?: Map<string, Promise<FetchPreviewTtsResult>>;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
}): Promise<FetchPreviewTtsResult> {
  const { turn, cache, inFlight, signal, fetcher = fetch } = options;
  const key = buildTtsCacheKey(turn.assistantId, turn.voice, turn.spokenText);
  const cached = cache.get(key);
  if (cached) {
    return { audioBase64: cached, fromCache: true, fallbackToBrowser: false };
  }

  const existing = inFlight?.get(key);
  if (existing) {
    return raceWithAbort(existing, signal);
  }

  const requestPromise = (async (): Promise<FetchPreviewTtsResult> => {
    try {
      const resp = await fetcher(apiUrl('/api/tts'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: turn.spokenText,
          assistantId: turn.assistantId,
          voice: turn.voice,
        }),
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
    } catch {
      return { audioBase64: null, fromCache: false, fallbackToBrowser: true };
    } finally {
      inFlight?.delete(key);
    }
  })();

  inFlight?.set(key, requestPromise);
  return raceWithAbort(requestPromise, signal);
}

/**
 * Silently pre-warms all landing voice preview turns in parallel so clicking
 * "Try Voice Preview" plays instantly with zero cold wait.
 */
export async function preloadVoicePreviewTurns(options: {
  cache: Map<string, string>;
  inFlight: Map<string, Promise<FetchPreviewTtsResult>>;
  fetcher?: typeof fetch;
}): Promise<void> {
  await Promise.allSettled(
    VOICE_PREVIEW_TURNS.map((turn) =>
      fetchPreviewTtsAudio({
        turn,
        cache: options.cache,
        inFlight: options.inFlight,
        fetcher: options.fetcher,
      }),
    ),
  );
}

/**
 * Converts base64 WAV audio once into a lightweight Blob Object URL for
 * instant zero-copy browser playback.
 */
export function base64WavToObjectUrl(audioBase64: string): string {
  try {
    const binary = atob(audioBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: 'audio/wav' });
    return URL.createObjectURL(blob);
  } catch {
    return `data:audio/wav;base64,${audioBase64}`;
  }
}
