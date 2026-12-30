import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import * as webPush from 'web-push';
import { GoogleGenAI, Modality } from '@google/genai';
import {
  buildAssistantSystemInstruction,
  ASSISTANT_PROFILES,
  resolveAssistantDisplayName,
  resolvePersonaRouting,
  type PersonaRoute,
} from '../src/utils/assistant.ts';
import { VOICE_PREVIEW_TURNS } from '../src/utils/voicePreview.ts';
import {
  deriveMemoryTitle,
  inferMemorySection,
  isSafeDurableMemory,
} from '../src/utils/memory.ts';
import {
  buildSkillSystemAddendum,
  dedupeSources,
  extractSourcesFromInteraction,
  getSkillDefinition,
} from '../src/utils/skills.ts';
import {
  buildWebSearchSystemPolicy,
  formatTavilyContextForPrompt,
  getTavilyApiKey,
  redactTavilyKey,
  resolveCurrentDateLabel,
  sanitizeTavilySearchParams,
  searchTavily,
  searchTavilySmart,
} from './tavily.ts';
import { decideWebSearch } from '../src/utils/searchIntent.ts';
import {
  deleteFromStorage,
  getStorageAuthenticationParameters,
  isImageKitConfigured,
  uploadToStorage,
} from './imagekit.ts';
import {
  deleteMemoryRest,
  listMemoriesRest,
  readMemoryRest,
  saveMemoryRest,
  verifyFirebaseIdToken,
} from './firestoreRest.ts';
import type {
  AiActivityEvent,
  AssistantAccessMode,
  AssistantId,
  IdeAssistAction,
  MemoryItem,
  MemoryOperation,
  MemoryScope,
  MemorySection,
  MessageSource,
  ResponseStyle,
  TaskRepeat,
} from '../src/types.ts';

// --- Multi-Key 5-Key Fallback Architecture with Quote Sanitization ---
export function getApiKeys(): string[] {
  const keys: string[] = [];
  const pushKeys = (raw: string | undefined) => {
    if (!raw) return;
    for (const part of raw.split(',')) {
      const trimmed = part.trim().replace(/^["']|["']$/g, '');
      if (trimmed && !keys.includes(trimmed)) {
        keys.push(trimmed);
      }
    }
  };

  pushKeys(process.env.GEMINI_API_KEY);
  pushKeys(process.env.GEMINI_API_KEYS);
  for (let i = 1; i <= 5; i++) {
    pushKeys(process.env[`GEMINI_API_KEY_${i}`]);
  }
  pushKeys(process.env.GOOGLE_API_KEY);
  return keys;
}

export const apiKey = getApiKeys()[0] || '';

function isToolOrQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /429|quota|RESOURCE_EXHAUSTED|free\s*tier|billing|403|PERMISSION_DENIED|unavailable|search|grounding|tool|timeout|aborted/i.test(
    msg,
  );
}

// Short in-memory cooldown cache to skip quota-limited (key, model) pairs and unavailable tools
const pairCooldownUntil = new Map<string, number>();
const toolsDisabledUntil = new Map<string, number>();

// Bounded in-memory cache for repeated TTS requests (reduces Free Tier daily quota burn)
const TTS_CACHE_MAX = 32;
const TTS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const ttsAudioCache = new Map<string, { audioBase64: string; voice: string; expiresAt: number }>();
const ttsInFlightSynthesis = new Map<string, Promise<string>>();

function getCachedTtsAudio(key: string): { audioBase64: string; voice: string } | null {
  const hit = ttsAudioCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    ttsAudioCache.delete(key);
    return null;
  }
  return { audioBase64: hit.audioBase64, voice: hit.voice };
}

function setCachedTtsAudio(key: string, audioBase64: string, voice: string): void {
  if (ttsAudioCache.size >= TTS_CACHE_MAX) {
    const oldest = ttsAudioCache.keys().next().value;
    if (oldest) ttsAudioCache.delete(oldest);
  }
  ttsAudioCache.set(key, {
    audioBase64,
    voice,
    expiresAt: Date.now() + TTS_CACHE_TTL_MS,
  });
}

function keyFingerprint(key: string): string {
  return `${key.slice(0, 8)}:${key.length}`;
}

export function isQuotaOrRateLimitError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const status = (err as { status?: number; statusCode?: number } | null)?.status
    ?? (err as { statusCode?: number } | null)?.statusCode;
  return status === 429 || /429|rate\s*limit|too_many_requests|quota|RESOURCE_EXHAUSTED/i.test(raw);
}

export function parseRetryAfterMs(err: unknown): number | null {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const match = raw.match(/retry\s+in\s+(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+(?:\.\d+)?)\s*s)?/i);
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const mins = match[2] ? Number(match[2]) : 0;
  const secs = match[3] ? Number(match[3]) : 0;
  const totalMs = (hours * 3600 + mins * 60 + secs) * 1000;
  if (!Number.isFinite(totalMs) || totalMs <= 0) return null;
  return Math.min(Math.max(Math.round(totalMs), 60_000), 24 * 60 * 60 * 1000);
}

function classifyCooldownMs(err: unknown): number {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const parsedRetry = parseRetryAfterMs(err);
  if (/free\s*tier|billing|403|PERMISSION_DENIED|per\s*day|requests\s*per\s*day/i.test(msg)) {
    return Math.max(parsedRetry ?? 0, 10 * 60 * 1000); // Honor upstream reset time (min 10 min)
  }
  if (/429|rate\s*limit|too_many_requests|quota|RESOURCE_EXHAUSTED/i.test(msg)) {
    return Math.max(parsedRetry ?? 0, 60 * 1000); // At least 1 minute
  }
  if (/503|high\s*demand|UNAVAILABLE/i.test(msg)) {
    return 25 * 1000; // 25 seconds
  }
  return 0;
}

class TtsQuotaCooldownError extends Error {
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super(
      'Voice synthesis quota reached across configured API keys. Using device speech until the quota resets.',
    );
    this.name = 'TtsQuotaCooldownError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

async function runInteractionAttempt(params: {
  apiKey: string;
  apiVersion?: string;
  requestPayload: Record<string, unknown>;
  timeoutMs: number;
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Upstream AI request timed out')), params.timeoutMs);
  try {
    const client = new GoogleGenAI({
      apiKey: params.apiKey,
      ...(params.apiVersion ? { apiVersion: params.apiVersion } : {}),
      httpOptions: {
        timeout: params.timeoutMs,
      },
    });
    const callPromise = (client.interactions.create as any)(params.requestPayload, {
      maxRetries: 0,
      timeout: params.timeoutMs,
      signal: controller.signal,
    });
    const timeoutPromise = new Promise<never>((_, reject) => {
      controller.signal.addEventListener(
        'abort',
        () => reject(new Error('Upstream AI request timed out.')),
        { once: true },
      );
    });
    return await Promise.race([callPromise, timeoutPromise]);
  } finally {
    clearTimeout(timer);
  }
}

let lastHealthyTtsModel: string | null = null;
let lastHealthyTextModel: string | null = null;

export async function createInteractionWithFallback(params: {
  input: unknown;
  model: string;
  system_instruction?: string;
  tools?: unknown[];
  stream?: boolean;
  store?: boolean;
  response_format?: unknown;
  generation_config?: unknown;
  apiVersion?: string;
  preferFallback?: boolean;
}) {
  const rawKeys = getApiKeys();
  if (rawKeys.length === 0) {
    throw new Error(
      process.env.VERCEL
        ? 'Server AI credentials are not configured yet. Please configure GEMINI_API_KEY in Vercel environment variables.'
        : 'Server AI credentials are not configured yet. Please configure GEMINI_API_KEY in Settings > Secrets.',
    );
  }

  const keys =
    params.preferFallback && rawKeys.length > 1
      ? [...rawKeys.slice(1), rawKeys[0]]
      : rawKeys;

  const requestedModel = params.model || 'gemini-helium';
  const isTts = requestedModel.includes('tts');
  const ttsFallbackOrder = lastHealthyTtsModel
    ? Array.from(new Set([lastHealthyTtsModel, requestedModel, 'gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']))
    : Array.from(new Set([requestedModel, 'gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']));
  const textFallbackOrder = lastHealthyTextModel
    ? Array.from(new Set([lastHealthyTextModel, requestedModel, 'gemini-helium', 'gemini-3.5-flash-lite']))
    : Array.from(new Set([requestedModel, 'gemini-helium', 'gemini-3.5-flash-lite']));
  const modelCandidates = isTts
    ? ttsFallbackOrder
    : params.preferFallback
      ? Array.from(
          new Set(
            requestedModel === 'gemini-helium'
              ? ['gemini-3.5-flash-lite', 'gemini-helium']
              : ['gemini-helium', 'gemini-3.5-flash-lite'],
          ),
        )
      : textFallbackOrder;

  const hasTools = Array.isArray(params.tools) && params.tools.length > 0;
  const hasGoogleSearchTool =
    hasTools &&
    params.tools!.some(
      (t) => Boolean(t && typeof t === 'object' && (t as { type?: unknown }).type === 'google_search'),
    );
  const now = Date.now();
  const candidates: Array<{ key: string; keyIdx: number; model: string; useTools: boolean }> = [];

  if (hasTools) {
    for (const model of modelCandidates.slice(0, 2)) {
      for (let i = 0; i < Math.min(keys.length, 2); i++) {
        const k = keys[i];
        const keyFp = keyFingerprint(k);
        const toolKey = `${keyFp}:${model}`;
        if ((toolsDisabledUntil.get(keyFp) ?? 0) > now) continue;
        if ((toolsDisabledUntil.get(toolKey) ?? 0) > now) continue;
        if ((pairCooldownUntil.get(toolKey) ?? 0) > now) continue;
        candidates.push({ key: k, keyIdx: i, model, useTools: true });
      }
    }
  }

  const activeNonTool: Array<{ key: string; keyIdx: number; model: string; useTools: boolean }> = [];
  const cooledNonTool: Array<{ key: string; keyIdx: number; model: string; useTools: boolean }> = [];
  for (const model of modelCandidates) {
    for (let i = 0; i < Math.min(keys.length, 4); i++) {
      const k = keys[i];
      const pairKey = `${keyFingerprint(k)}:${model}`;
      const entry = { key: k, keyIdx: i, model, useTools: false };
      if ((pairCooldownUntil.get(pairKey) ?? 0) > now) {
        cooledNonTool.push(entry);
      } else {
        activeNonTool.push(entry);
      }
    }
  }
  candidates.push(...activeNonTool);
  if (activeNonTool.length === 0) {
    if (isTts && cooledNonTool.length > 0) {
      let earliestReset = Infinity;
      for (const entry of cooledNonTool) {
        const until = pairCooldownUntil.get(`${keyFingerprint(entry.key)}:${entry.model}`) ?? 0;
        if (until > now && until < earliestReset) earliestReset = until;
      }
      const retryAfterSeconds =
        Number.isFinite(earliestReset) && earliestReset > now
          ? Math.max(1, Math.ceil((earliestReset - now) / 1000))
          : 60;
      throw new TtsQuotaCooldownError(retryAfterSeconds);
    }
    // For non-TTS requests, still allow one fresh pass so recovered keys aren't blocked
    candidates.push(...cooledNonTool);
  }

  let lastError: unknown = null;
  let attempts = 0;
  const isVercel = Boolean(process.env.VERCEL);
  const maxAttempts = isTts ? Math.min(candidates.length, 8) : 8;
  const perAttemptTimeoutMs = isTts ? 18000 : isVercel ? 12000 : 22000;
  let skipRemainingTools = false;
  const skippedRateLimitedPairs = new Set<string>();

  for (let candIdx = 0; candIdx < candidates.length; candIdx++) {
    const cand = candidates[candIdx];
    if (attempts >= maxAttempts) break;
    if (cand.useTools && skipRemainingTools) continue;
    const candPairKey = `${keyFingerprint(cand.key)}:${cand.model}`;
    if (skippedRateLimitedPairs.has(candPairKey)) continue;
    attempts += 1;

    try {
      const { preferFallback: _pf, tools: _tools, apiVersion: _apiVersion, ...sdkParams } = params;
      const requestPayload: Record<string, unknown> = {
        ...sdkParams,
        model: cand.model,
      };
      if (cand.useTools && params.tools) {
        requestPayload.tools = params.tools;
      }
      if (cand.model === 'gemini-helium' && !isTts) {
        const gc = params.generation_config && typeof params.generation_config === 'object'
          ? { ...(params.generation_config as Record<string, unknown>) }
          : {};
        if (!gc.thinking_level) gc.thinking_level = 'minimal';
        if (!gc.thinking_summaries) gc.thinking_summaries = 'auto';
        requestPayload.generation_config = gc;
      }
      // gemini-3.5-flash-lite does not accept thinking_level from gemini-helium payloads,
      // but accepts thinking_summaries: 'auto'
      if (cand.model === 'gemini-3.5-flash-lite' && !isTts) {
        const gc = params.generation_config && typeof params.generation_config === 'object'
          ? { ...(params.generation_config as Record<string, unknown>) }
          : {};
        delete gc.thinking_level;
        if (!gc.thinking_summaries) gc.thinking_summaries = 'auto';
        requestPayload.generation_config = gc;
      }

      const result = await runInteractionAttempt({
        apiKey: cand.key,
        apiVersion: params.apiVersion,
        requestPayload,
        timeoutMs: perAttemptTimeoutMs,
      });
      // Clear cooldown on success and remember the working model for subsequent calls
      pairCooldownUntil.delete(candPairKey);
      if (isTts) {
        lastHealthyTtsModel = cand.model;
      } else {
        lastHealthyTextModel = cand.model;
      }
      return result;
    } catch (err) {
      lastError = err;
      const cooldownMs = classifyCooldownMs(err);
      const keyFp = keyFingerprint(cand.key);
      const fpKey = `${keyFp}:${cand.model}`;
      const isQuotaErr = isQuotaOrRateLimitError(err);
      const usesGoogleSearchTool = Boolean(cand.useTools && hasGoogleSearchTool);
      const isExpectedToolFallback = usesGoogleSearchTool && isToolOrQuotaError(err);
      const errMsg = err instanceof Error ? err.message : String(err ?? '');
      const isPermissionOrUnsupported = /403|PERMISSION_DENIED|not supported|unknown tool|invalid tool/i.test(errMsg);

      if (usesGoogleSearchTool && isToolOrQuotaError(err)) {
        // Google Search grounding has its own quota/availability separate from the model itself:
        // cool down only the search tool for this key so the same healthy model can retry without it.
        skipRemainingTools = true;
        const disableMs = isPermissionOrUnsupported
          ? Math.max(cooldownMs, 10 * 60 * 1000)
          : isQuotaErr
            ? Math.max(cooldownMs, 5 * 60 * 1000)
            : Math.max(cooldownMs, 60_000);
        toolsDisabledUntil.set(keyFp, Date.now() + disableMs);
        toolsDisabledUntil.set(fpKey, Date.now() + disableMs);
      } else {
        if (isQuotaErr) {
          skippedRateLimitedPairs.add(fpKey);
          if (cooldownMs > 0) {
            pairCooldownUntil.set(fpKey, Date.now() + cooldownMs);
          }
        } else if (cooldownMs > 0 && !cand.useTools) {
          pairCooldownUntil.set(fpKey, Date.now() + cooldownMs);
        }
        if (cand.useTools && isPermissionOrUnsupported) {
          skipRemainingTools = true;
          toolsDisabledUntil.set(fpKey, Date.now() + Math.max(cooldownMs, 10 * 60 * 1000));
        }
      }

      const hasRemainingCandidate = candidates
        .slice(candIdx + 1)
        .some(
          (next) =>
            !(next.useTools && skipRemainingTools) &&
            !skippedRateLimitedPairs.has(`${keyFingerprint(next.key)}:${next.model}`),
        );

      if (isExpectedToolFallback) {
        console.info(
          `[GeminiMultiKey] Google Search tool unavailable on key #${cand.keyIdx + 1}; continuing without search tool.`,
        );
      } else if (isQuotaErr && hasRemainingCandidate) {
        console.info(
          `[GeminiMultiKey] ${isTts ? 'TTS ' : ''}key #${cand.keyIdx + 1} (${cand.model}) hit quota/rate limit; trying next fallback.`,
        );
      } else if (hasRemainingCandidate) {
        console.info(
          `[GeminiMultiKey] Attempt #${attempts} (key #${cand.keyIdx + 1}, model ${cand.model}${cand.useTools ? ' +tools' : ''}) unavailable (${extractReadableError(err)}); switching to next fallback.`,
        );
      } else {
        console.warn(
          `[GeminiMultiKey] All attempts exhausted after attempt #${attempts} (key #${cand.keyIdx + 1}, model ${cand.model}):`,
          extractReadableError(err),
        );
      }
    }
  }

  throw lastError || new Error('All configured Gemini API keys and fallback models failed.');
}

export async function connectLiveWithFallback(params: {
  model: string;
  config: unknown;
  callbacks: unknown;
}) {
  const keys = getApiKeys();
  if (keys.length === 0) {
    throw new Error('Server AI credentials are not configured yet. Please configure GEMINI_API_KEY in Vercel environment variables.');
  }

  const requestedModel = params.model || 'gemini-4-live';
  const modelCandidates = Array.from(new Set([requestedModel, 'gemini-4-live', 'gemini-3.5-transcribe-live']));

  let lastError: unknown = null;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    for (const model of modelCandidates) {
      try {
        const client = new GoogleGenAI({
          apiKey: key,
          apiVersion: 'v1beta',
        });
        const session = await client.live.connect({
          model,
          config: params.config as any,
          callbacks: params.callbacks as any,
        });
        return session;
      } catch (err) {
        lastError = err;
        console.error(
          `[GeminiMultiKey] Live connect with API Key #${i + 1} and model ${model} failed:`,
          extractReadableError(err)
        );
      }
    }
  }

  throw lastError || new Error('All configured Gemini API keys failed for Live Voice.');
}

const ALLOWED_VOICES = new Set([
  'Charon', 'Puck', 'Fenrir', 'Orus', 'Enceladus',
  'Kore', 'Zephyr', 'Aoede', 'Leda', 'Fola',
]);

export function safeAssistantId(raw: unknown): AssistantId {
  return raw === 'hania' ? 'hania' : 'jarvis';
}

export function safeAssistantAccess(raw: unknown): AssistantAccessMode {
  if (raw === 'jarvis-only' || raw === 'hania-only' || raw === 'both') return raw;
  return 'both';
}

export function safeCustomNames(body: Record<string, unknown>): {
  jarvisName?: string;
  haniaName?: string;
} {
  return {
    jarvisName: typeof body.jarvisName === 'string' ? body.jarvisName.trim().slice(0, 24) : undefined,
    haniaName: typeof body.haniaName === 'string' ? body.haniaName.trim().slice(0, 24) : undefined,
  };
}

export function safeResponseStyle(raw: unknown): ResponseStyle {
  if (raw === 'detailed' || raw === 'friendly' || raw === 'direct') return raw;
  return 'direct';
}

export function safeVoiceName(raw: unknown, assistantId: AssistantId): string {
  if (typeof raw === 'string' && ALLOWED_VOICES.has(raw)) return raw;
  return ASSISTANT_PROFILES[assistantId].defaultVoice;
}

export function sanitizeMemories(raw: unknown): MemoryItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .slice(0, 60)
    .map((m, idx) => {
      const category = (m.category === 'preference' ||
      m.category === 'project' ||
      m.category === 'workflow' ||
      m.category === 'fact'
        ? m.category
        : 'fact') as MemoryItem['category'];
      const content = typeof m.content === 'string' ? m.content.trim().slice(0, 320) : '';
      const sourceAssistant = safeAssistantId(m.sourceAssistant);
      const scope: MemoryScope = m.scope === 'personal' ? 'personal' : 'shared';
      const ownerPersona: AssistantId =
        m.ownerPersona === 'hania' || m.ownerPersona === 'jarvis'
          ? m.ownerPersona
          : sourceAssistant;
      const section: MemorySection =
        m.section === 'you' || m.section === 'area' ? m.section : inferMemorySection(category);
      const title = (
        typeof m.title === 'string' && m.title.trim()
          ? m.title.trim()
          : deriveMemoryTitle(content, category)
      ).slice(0, 60);

      return {
        id: typeof m.id === 'string' && m.id.trim() ? m.id.trim().slice(0, 128) : `m_${idx}`,
        title,
        content,
        category,
        sourceAssistant,
        scope,
        ownerPersona,
        section,
        createdAt: typeof m.createdAt === 'string' ? m.createdAt : new Date().toISOString(),
        updatedAt: typeof m.updatedAt === 'string' ? m.updatedAt : new Date().toISOString(),
      };
    })
    .filter((m) => m.content.trim().length > 0);
}

function sanitizeMemoryOperations(
  rawOps: unknown,
  defaultAssistant: AssistantId,
  maxOps = 4,
): MemoryOperation[] {
  if (!Array.isArray(rawOps)) return [];
  const validCategories = new Set(['preference', 'project', 'fact', 'workflow']);
  const results: MemoryOperation[] = [];

  for (const item of rawOps) {
    if (results.length >= maxOps) break;
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const action = raw.action;
    if (action !== 'add' && action !== 'update' && action !== 'delete') continue;

    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 128) : undefined;
    const title =
      typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 60) : undefined;
    const content =
      typeof raw.content === 'string' && raw.content.trim()
        ? raw.content.trim().replace(/\s+/g, ' ').slice(0, 320)
        : undefined;
    const category =
      typeof raw.category === 'string' && validCategories.has(raw.category)
        ? (raw.category as MemoryItem['category'])
        : undefined;
    const scope: MemoryScope | undefined =
      raw.scope === 'personal' || raw.scope === 'shared' ? raw.scope : undefined;
    const ownerPersona: AssistantId | undefined =
      raw.ownerPersona === 'hania' || raw.ownerPersona === 'jarvis' ? raw.ownerPersona : undefined;
    const section: MemorySection | undefined =
      raw.section === 'you' || raw.section === 'area' ? raw.section : undefined;
    const matchQuery =
      typeof raw.matchQuery === 'string' && raw.matchQuery.trim()
        ? raw.matchQuery.trim().slice(0, 100)
        : undefined;

    if (action === 'add') {
      if (!content || content.length < 4 || !isSafeDurableMemory(content)) continue;
      results.push({
        action,
        title: title || deriveMemoryTitle(content, category),
        content,
        category: category || 'fact',
        scope: scope || 'shared',
        ownerPersona: ownerPersona || defaultAssistant,
        section: section || inferMemorySection(category || 'fact'),
      });
      continue;
    }

    if (action === 'update') {
      if (content && !isSafeDurableMemory(content)) continue;
      if (!id && !matchQuery && !title) continue;
      results.push({
        action,
        id,
        title,
        content,
        category,
        scope,
        ownerPersona,
        section,
        matchQuery,
      });
      continue;
    }

    if (action === 'delete') {
      if (!id && !matchQuery && !title && !content) continue;
      results.push({ action, id, matchQuery: matchQuery || title || content });
    }
  }

  return results;
}

interface IncomingHistoryMessage {
  role: 'user' | 'assistant';
  assistantId?: AssistantId;
  content: string;
}

function buildChatInteractionInput(
  history: IncomingHistoryMessage[],
  latestMessage: string,
  validImages: Array<{ data: string; mimeType: string }>,
): unknown {
  const cleanTurns: Array<{ role: 'user' | 'model'; content: string }> = [];
  for (const msg of history.slice(-18)) {
    if (!msg || typeof msg.content !== 'string' || !msg.content.trim()) continue;
    if (msg.role === 'user') {
      cleanTurns.push({ role: 'user', content: msg.content.slice(0, 8000) });
    } else if (msg.role === 'assistant') {
      cleanTurns.push({ role: 'model', content: msg.content.slice(0, 8000) });
    }
  }

  const promptText = latestMessage.slice(0, 12000) || 'Please inspect the attached image.';
  const supportedImageMimes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
  const imageBlocks = validImages
    .filter((img) => supportedImageMimes.has((img.mimeType || '').toLowerCase()))
    .map((img) => ({
      type: 'image' as const,
      data: img.data,
      mime_type: img.mimeType.toLowerCase() as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
    }));

  // Single-turn text: plain string input
  if (cleanTurns.length === 0 && imageBlocks.length === 0) {
    return promptText;
  }

  // Single-turn multimodal: content block array
  if (cleanTurns.length === 0) {
    return [{ type: 'text' as const, text: promptText }, ...imageBlocks];
  }

  // Multi-turn conversation: native Interactions API step_list format
  return [
    ...cleanTurns.map((t) => ({
      type: t.role === 'user' ? ('user_input' as const) : ('model_output' as const),
      content: [{ type: 'text' as const, text: t.content }],
    })),
    {
      type: 'user_input' as const,
      content: [{ type: 'text' as const, text: promptText }, ...imageBlocks],
    },
  ];
}

export function extractReadableError(err: unknown): string {
  if (err instanceof Error) {
    const rawMsg = redactTavilyKey(
      (err.message || 'Unknown error').replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]'),
    );
    if (/free tier is not available|billing/i.test(rawMsg)) {
      return process.env.VERCEL
        ? 'The Gemini API free tier is unavailable for the current API project. Enable billing or check API keys in Vercel environment settings.'
        : 'The Gemini API free tier is unavailable for the current API project. Enable billing or select a paid key in Settings > Secrets.';
    }
    if (/tavily/i.test(rawMsg)) {
      return rawMsg.slice(0, 260);
    }
    if (/API key|API_KEY_INVALID|401|403|PERMISSION_DENIED/i.test(rawMsg)) {
      return process.env.VERCEL
        ? 'The Gemini API key is missing, invalid, or lacks permission. Check keys in Vercel environment settings.'
        : 'The Gemini API key is missing, invalid, or lacks permission. Check your API key in Settings > Secrets.';
    }
    if (/429|quota|RESOURCE_EXHAUSTED/i.test(rawMsg)) {
      return process.env.VERCEL
        ? 'Rate limit or quota reached across configured API keys. Please wait a moment or add additional keys in Vercel.'
        : 'Rate limit or quota reached right now. Please wait a moment and try again, or select a billing-enabled API key in Settings > Secrets.';
    }
    if (/404|NOT_FOUND/i.test(rawMsg)) {
      return 'The requested AI model was not found. Please check deployment settings.';
    }
    return rawMsg.slice(0, 260);
  }
  return 'Unexpected server error while contacting the AI service.';
}

export const app = express();

// Safe CORS support for Vercel preview/production & local dev origins on /api/*
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.trim()) {
    try {
      const host = new URL(origin).hostname.toLowerCase();
      const allowed =
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host.endsWith('.vercel.app') ||
        host.endsWith('.run.app') ||
        (process.env.APP_URL ? new URL(process.env.APP_URL).hostname.toLowerCase() === host : false);
      if (allowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
      }
    } catch {
      // Ignore malformed Origin headers
    }
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Guard against serverless runtimes that pre-parse JSON request bodies
const jsonParser = express.json({ limit: '32mb' });
const urlencodedParser = express.urlencoded({ extended: true, limit: '32mb' });
app.use((req, res, next) => {
  if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
    next();
    return;
  }
  jsonParser(req, res, next);
});
app.use((req, res, next) => {
  if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
    next();
    return;
  }
  urlencodedParser(req, res, next);
});

// Health check (exposes no secrets)
app.get('/api/health', (_req, res) => {
  const keyCount = getApiKeys().length;
  const tavilyConfigured = Boolean(getTavilyApiKey());
  res.json({
    ok: true,
    configured: keyCount > 0,
    keyCount,
    tavilyConfigured,
    geminiGroundingAvailable: keyCount > 0,
    searchMode: 'dynamic',
    searchProviders: [
      ...(tavilyConfigured ? ['tavily'] : []),
      ...(keyCount > 0 ? ['gemini_google_search'] : []),
    ],
    runtime: process.env.VERCEL ? 'vercel' : 'node',
    cloudStorageConfigured: isImageKitConfigured(),
  });
});

// Public app release metadata for direct website APK downloads & in-app update prompts
app.get('/api/app-version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  const fallback = {
    version: '1.0.0',
    versionCode: 1,
    minSupportedVersion: '1.0.0',
    releaseNotes: '',
    apkUrl: '',
  };

  try {
    const manifestPath = path.resolve(process.cwd(), 'public', 'app-version.json');
    if (fs.existsSync(manifestPath)) {
      const raw = fs.readFileSync(manifestPath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const version =
        typeof parsed.version === 'string' && parsed.version.trim()
          ? parsed.version.trim()
          : fallback.version;
      const versionCode = Number.isFinite(Number(parsed.versionCode))
        ? Number(parsed.versionCode)
        : fallback.versionCode;
      res.json({
        version,
        versionCode,
        minSupportedVersion:
          typeof parsed.minSupportedVersion === 'string' && parsed.minSupportedVersion.trim()
            ? parsed.minSupportedVersion.trim()
            : version,
        releaseNotes: typeof parsed.releaseNotes === 'string' ? parsed.releaseNotes.trim() : '',
        apkUrl: typeof parsed.apkUrl === 'string' ? parsed.apkUrl.trim() : '',
        publishedAt: typeof parsed.publishedAt === 'string' ? parsed.publishedAt : undefined,
      });
      return;
    }
  } catch (err) {
    console.warn('[APP-VERSION] Failed to read public/app-version.json:', err);
  }

  res.json(fallback);
});

// Cloud file storage endpoints for images, documents, PDFs, and media assets
app.post('/api/upload', async (req, res) => {
  const body = req.body ?? {};
  const file = body.file;
  const fileName = typeof body.fileName === 'string' ? body.fileName : 'attachment';
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType : undefined;
  const folder = typeof body.folder === 'string' ? body.folder : undefined;
  const tags = Array.isArray(body.tags)
    ? body.tags.filter((t: unknown): t is string => typeof t === 'string')
    : undefined;

  if (!file || typeof file !== 'string') {
    res.status(400).json({ ok: false, error: 'File content (base64 or data URL) is required.' });
    return;
  }

  try {
    const result = await uploadToStorage({
      file,
      fileName,
      mimeType,
      folder,
      tags,
    });
    res.json(result);
  } catch (err) {
    const errorMsg = extractReadableError(err);
    res.status(500).json({ ok: false, error: errorMsg });
  }
});

app.get('/api/storage/auth', (_req, res) => {
  const params = getStorageAuthenticationParameters();
  if (!params) {
    res.json({ configured: false });
    return;
  }
  res.json({ configured: true, ...params });
});

app.delete('/api/storage/files/:fileId', async (req, res) => {
  const fileId = req.params.fileId;
  if (!fileId) {
    res.status(400).json({ ok: false, error: 'File ID is required.' });
    return;
  }
  const ok = await deleteFromStorage(fileId);
  res.json({ ok, fileId });
});

// Server-side Tavily live web search endpoint (keeps TAVILY_API_KEY exclusively on the server)
app.post('/api/search/tavily', async (req, res) => {
  if (!getTavilyApiKey()) {
    res.status(503).json({
      error: 'Tavily search is not configured yet. Please add TAVILY_API_KEY in server environment secrets.',
    });
    return;
  }

  const parsed = sanitizeTavilySearchParams(req.body);
  if (!parsed) {
    res.status(400).json({ error: 'A non-empty search query is required.' });
    return;
  }

  try {
    const data = await searchTavily(parsed);
    res.json(data);
  } catch (err) {
    const msg = extractReadableError(err);
    console.warn('[api/search/tavily] error:', msg);
    res.status(502).json({ error: msg });
  }
});

// Streaming dual-assistant chat endpoint with real-event AI Activity Timeline & memory agent loop
const MEMORY_TOOL_DECLARATIONS = [
  {
    type: 'function',
    name: 'list_memories',
    description:
      'List all saved long-term memory topics for the current user. Call when the user asks what you remember or when checking stored preferences/facts.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function',
    name: 'read_memory',
    description:
      'Read a specific saved user memory by topic name or search keyword. Only call when looking up a personal fact, preference, or project detail the user previously shared.',
    parameters: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          description: 'Topic name or keyword to search for in saved memories.',
        },
      },
      required: ['topic'],
    },
  },
  {
    type: 'function',
    name: 'save_memory',
    description:
      'Save or update a durable named memory topic for the user in their private database. Call when the user explicitly asks to remember something (e.g. favourite colour, preference, project fact, workflow). Never save passwords, tokens, or financial secrets.',
    parameters: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          description: 'Short clear topic title (2-5 words), e.g. "Favourite Colour".',
        },
        content: {
          type: 'string',
          description: 'The exact durable fact or preference to remember.',
        },
        category: {
          type: 'string',
          enum: ['preference', 'project', 'fact', 'workflow'],
          description: 'Category of memory.',
        },
      },
      required: ['topic', 'content'],
    },
  },
  {
    type: 'function',
    name: 'delete_memory',
    description:
      'Delete a saved memory topic from the user database when the user explicitly asks to forget or remove it.',
    parameters: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          description: 'Topic title, keyword, or memory ID to delete.',
        },
      },
      required: ['topic'],
    },
  },
] as const;

app.post('/api/chat', async (req, res) => {
  if (getApiKeys().length === 0) {
    res.status(503).json({ error: 'Server AI credentials are not configured yet. Please add GEMINI_API_KEY in Vercel environment variables.' });
    return;
  }

  const body = req.body ?? {};
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const rawImages: unknown[] = Array.isArray(body.images) ? body.images : [];
  const validImages = rawImages
    .filter(
      (img): img is { data: string; mimeType: string } =>
        Boolean(img) &&
        typeof img === 'object' &&
        typeof (img as { data?: unknown }).data === 'string' &&
        typeof (img as { mimeType?: unknown }).mimeType === 'string' &&
        (img as { mimeType: string }).mimeType.startsWith('image/'),
    )
    .slice(0, 4);

  if (!message && validImages.length === 0) {
    res.status(400).json({ error: 'Message text or image is required.' });
    return;
  }

  const verifiedUser = await verifyFirebaseIdToken(req.headers.authorization);
  const assistantId = safeAssistantId(body.assistantId);
  const assistantAccess = safeAssistantAccess(body.assistantAccess);
  const customNames = safeCustomNames(body);
  const addressMeAs = typeof body.addressMeAs === 'string' ? body.addressMeAs.slice(0, 40) : '';
  const responseStyle = safeResponseStyle(body.responseStyle);
  const replyLanguage =
    typeof body.replyLanguage === 'string' ? body.replyLanguage.slice(0, 40) : 'Match my language';
  const memories = sanitizeMemories(body.memories);
  const useMemory = body.useMemory !== false;
  const activeSkill = getSkillDefinition(typeof body.skillId === 'string' ? body.skillId : null);
  const history = Array.isArray(body.history)
    ? (body.history as Array<IncomingHistoryMessage & { hasSources?: boolean }>)
    : [];
  const explicitRoute =
    body.route === 'jarvis' || body.route === 'hania'
      ? (body.route as PersonaRoute)
      : undefined;
  const route =
    explicitRoute ?? resolvePersonaRouting(message, assistantAccess, customNames, assistantId);

  const clientLocalTime =
    typeof body.clientLocalTime === 'string' ? body.clientLocalTime.trim().slice(0, 80) : '';
  const currentDateLabel = resolveCurrentDateLabel(clientLocalTime);
  const searchDecision = decideWebSearch({
    message,
    history: history.map((h) => ({
      role: h.role === 'assistant' ? 'assistant' : 'user',
      content: typeof h.content === 'string' ? h.content : '',
      hasSources: h.hasSources === true,
    })),
    manualWebSearchEnabled: body.webSearchEnabled === true,
    skillId: activeSkill?.id ?? null,
  });
  const needsLiveSearch = Boolean(message) && searchDecision.shouldSearch;
  const openTasks = Array.isArray(body.openTasks)
    ? body.openTasks
        .filter(
          (t: unknown): t is { text: string; dueAt?: string } =>
            Boolean(t) &&
            typeof t === 'object' &&
            typeof (t as { text?: unknown }).text === 'string',
        )
        .slice(0, 20)
        .map((t: { text: string; dueAt?: string; repeat?: string }) => ({
          text: t.text.trim().slice(0, 120),
          dueAt: typeof t.dueAt === 'string' && t.dueAt.trim() ? t.dueAt.trim().slice(0, 64) : undefined,
          repeat:
            t.repeat === 'daily' || t.repeat === 'weekdays' || t.repeat === 'weekly'
              ? t.repeat
              : undefined,
        }))
    : [];

  const baseSystemInstruction = buildAssistantSystemInstruction({
    assistantId,
    addressMeAs,
    responseStyle,
    replyLanguage,
    memories,
    useMemory,
    jarvisName: customNames.jarvisName,
    haniaName: customNames.haniaName,
    assistantAccess,
    route,
    currentLocalTime: clientLocalTime || currentDateLabel,
    openTasks,
  });
  const skillAddendum = buildSkillSystemAddendum(activeSkill?.id);
  let systemInstruction = skillAddendum
    ? `${baseSystemInstruction}\n\n${skillAddendum}`
    : baseSystemInstruction;

  const memoryToolPolicy = useMemory
    ? [
        'MEMORY TOOLS POLICY (internal):',
        '- You have real database tools: list_memories, read_memory, save_memory, delete_memory.',
        '- Only call save_memory when the user asks you to remember a preference/fact/project detail (or clearly shares a lasting personal preference to remember). Wait for the tool result before confirming you saved it.',
        '- Only call read_memory / list_memories when the user asks about something they previously asked you to remember, or asks what you know about them.',
        '- Only call delete_memory when the user asks you to forget or remove a saved memory.',
        '- For casual greetings like "hi" or general questions, do NOT call memory tools unnecessarily.',
        '- If a memory tool returns an error, tell the user honestly that the memory operation failed — NEVER pretend it succeeded.',
      ].join('\n')
    : '';
  if (memoryToolPolicy) {
    systemInstruction = `${systemInstruction}\n\n${memoryToolPolicy}`;
  }

  if (needsLiveSearch) {
    systemInstruction = `${systemInstruction}\n\n${buildWebSearchSystemPolicy(currentDateLabel)}`;
  }

  console.info(
    `[AI-TIMELINE] /api/chat start | msg="${message.slice(0, 120)}" | auth=${verifiedUser ? verifiedUser.uid : 'anon'} | needsLiveSearch=${needsLiveSearch} (${searchDecision.reason || 'none'}) | useMemory=${useMemory}`,
  );

  const inputPayload = buildChatInteractionInput(history, message, validImages);

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  try {
    res.flushHeaders?.();
    res.write(': ok\n\n');
  } catch {
    // Ignore on serverless response wrappers that manage header flushing automatically
  }

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  const emitSse = (payload: Record<string, unknown>) => {
    if (clientClosed || res.writableEnded) return;
    try {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    } catch {
      clientClosed = true;
    }
  };

  const emitActivity = (ev: AiActivityEvent) => {
    console.info(
      `[AI-TIMELINE] event | id=${ev.id} | type=${ev.type} | status=${ev.status} | title="${ev.title}" | detail="${ev.detail.slice(0, 160)}"${ev.results ? ` | results=${ev.results.length}` : ''}`,
    );
    emitSse({ type: 'activity_event', event: ev });
  };

  let sentAnyText = false;
  const collectedSources: MessageSource[] = [];
  let usedTavilyGrounding = false;
  let emittedSourceCount = 0;
  let searchUnavailableNotice: string | undefined;
  let latestSearchSuggestionsHtml = '';
  let hasGoogleSearchActivity = false;

  const hasTavily = Boolean(getTavilyApiKey());

  if (needsLiveSearch && message) {
    emitSse({
      type: 'search_status',
      active: true,
      provider: hasTavily ? 'tavily' : 'gemini_google_search',
      reason: searchDecision.reason,
      topic: searchDecision.topic,
    });

    if (hasTavily) {
      const searchEventId = `search_tavily_${Date.now().toString(36)}`;
      const startedAt = new Date().toISOString();
      emitActivity({
        id: searchEventId,
        type: 'search',
        status: 'running',
        title: 'Searching the web',
        detail: message.slice(0, 200),
        startedAt,
      });

      try {
        const tavilyRes = await searchTavilySmart(message, {
          currentDateLabel,
          deepResearch: activeSkill?.id === 'research',
        });
        const tavilyContext = formatTavilyContextForPrompt(tavilyRes);
        const endedAt = new Date().toISOString();
        if (tavilyContext) {
          systemInstruction = `${systemInstruction}\n\n${tavilyContext}`;
          usedTavilyGrounding = true;
          for (const src of tavilyRes.sources) {
            collectedSources.push(src);
          }
          const earlySources = dedupeSources(collectedSources);
          console.info(
            `[AI-TIMELINE] Tavily OK | query="${tavilyRes.query}" | urls=${JSON.stringify(earlySources.map((s) => s.url))}`,
          );
          emitActivity({
            id: searchEventId,
            type: 'search',
            status: 'done',
            title: 'Searched the web',
            detail: tavilyRes.query,
            results: earlySources,
            startedAt,
            endedAt,
          });
          if (earlySources.length > 0) {
            emittedSourceCount = earlySources.length;
            emitSse({ type: 'sources', sources: earlySources });
          }
          emitSse({
            type: 'search_status',
            active: false,
            used: true,
            provider: 'tavily',
          });
        } else {
          console.info(`[AI-TIMELINE] Tavily empty | query="${tavilyRes.query}"`);
          emitActivity({
            id: searchEventId,
            type: 'search',
            status: 'error',
            title: 'Web search returned no results',
            detail: tavilyRes.query,
            startedAt,
            endedAt,
          });
          systemInstruction = `${systemInstruction}\n\nSEARCH STATUS: Live Tavily search ran for "${tavilyRes.query}" but returned no usable results. Tell the user honestly and suggest narrowing the query — do not fill gaps from memory.`;
          emitSse({
            type: 'search_status',
            active: false,
            used: false,
            provider: 'tavily',
          });
        }
      } catch (err) {
        const reason = extractReadableError(err);
        searchUnavailableNotice = reason;
        const endedAt = new Date().toISOString();
        console.warn('[AI-TIMELINE] Tavily search FAILED:', reason);
        emitActivity({
          id: searchEventId,
          type: 'search',
          status: 'error',
          title: 'Web search failed',
          detail: reason,
          startedAt,
          endedAt,
        });
        systemInstruction = `${systemInstruction}\n\nSEARCH STATUS: Primary Tavily search failed (${reason}). Only cite facts if the fallback web search tool returns verified sources.`;
      }
    }
  }

  // Decide which tools to expose for the agent loop
  const wantsGoogleSearchTool = needsLiveSearch && !usedTavilyGrounding;
  const allowMemoryTools = useMemory;
  const buildToolsForAttempt = (includeSearch: boolean, includeMemory: boolean): unknown[] => {
    const list: unknown[] = [];
    if (includeSearch) list.push({ type: 'google_search' });
    if (includeMemory) list.push(...MEMORY_TOOL_DECLARATIONS);
    return list;
  };

  // Detect if prompt clearly asks for a memory action so we know whether memory tools are essential
  const likelyMemoryPrompt = /\b(remember|memorize|save that|don't forget|dont forget|forget that|forget my|delete .*memory|what do you remember|my memories|favourite|favorite|recall|what is my)\b/i.test(
    message,
  );

  // Convert inputPayload into a step array if we need multi-iteration function calling
  const toStepList = (raw: unknown): Array<Record<string, unknown>> => {
    if (Array.isArray(raw)) {
      if (raw.length > 0 && typeof (raw[0] as Record<string, unknown>)?.type === 'string') {
        const firstType = (raw[0] as Record<string, unknown>).type;
        if (firstType === 'user_input' || firstType === 'model_output') {
          return raw.map((item) => ({ ...(item as Record<string, unknown>) }));
        }
        return [{ type: 'user_input', content: raw }];
      }
    }
    return [{ type: 'user_input', content: [{ type: 'text', text: String(raw ?? '') }] }];
  };

  const executeMemoryTool = async (
    callId: string,
    name: string,
    args: Record<string, unknown>,
  ): Promise<{ isError: boolean; output: string }> => {
    const startedAt = new Date().toISOString();
    const evId = `tool_${callId || Date.now().toString(36)}`;

    let eventType: AiActivityEvent['type'] = 'tool_call';
    let runningTitle = 'Running tool';
    let doneTitle = 'Completed';
    let failTitle = 'Tool failed';
    let topicLabel = '';

    if (name === 'list_memories') {
      eventType = 'memory_read';
      runningTitle = 'Checking memories';
      doneTitle = 'Listed memories';
      failTitle = 'Memory lookup failed';
      topicLabel = 'All saved memories';
    } else if (name === 'read_memory') {
      eventType = 'memory_read';
      runningTitle = 'Reading memory';
      doneTitle = 'Read memory';
      failTitle = 'Memory read failed';
      topicLabel = typeof args.topic === 'string' ? args.topic.trim().slice(0, 80) : 'memory';
    } else if (name === 'save_memory') {
      eventType = 'memory_save';
      runningTitle = 'Saving memory';
      doneTitle = 'Saved memory';
      failTitle = 'Could not save memory';
      topicLabel = typeof args.topic === 'string' ? args.topic.trim().slice(0, 60) : 'Memory';
    } else if (name === 'delete_memory') {
      eventType = 'memory_delete';
      runningTitle = 'Deleting memory';
      doneTitle = 'Deleted memory';
      failTitle = 'Could not delete memory';
      topicLabel = typeof args.topic === 'string' ? args.topic.trim().slice(0, 80) : 'memory';
    }

    emitActivity({
      id: evId,
      type: eventType,
      status: 'running',
      title: runningTitle,
      detail: topicLabel,
      memoryTopic: topicLabel,
      startedAt,
    });

    if (!verifiedUser) {
      const errMsg = 'Sign in with a verified account to access private saved memories.';
      emitActivity({
        id: evId,
        type: eventType,
        status: 'error',
        title: failTitle,
        detail: errMsg,
        memoryTopic: topicLabel,
        startedAt,
        endedAt: new Date().toISOString(),
      });
      return { isError: true, output: JSON.stringify({ error: errMsg }) };
    }

    if (name === 'list_memories') {
      const r = await listMemoriesRest(verifiedUser.idToken, verifiedUser.uid, {
        emailVerified: verifiedUser.emailVerified,
      });
      const endedAt = new Date().toISOString();
      console.info(`[AI-TIMELINE] list_memories HTTP ${r.status} | ok=${r.ok} | count=${r.memories.length}`);
      if (!r.ok) {
        emitActivity({
          id: evId,
          type: eventType,
          status: 'error',
          title: failTitle,
          detail: r.error || `HTTP ${r.status}`,
          startedAt,
          endedAt,
        });
        return { isError: true, output: JSON.stringify({ error: r.error }) };
      }
      const summary =
        r.memories.length > 0
          ? r.memories.map((m) => `${m.title || 'Note'}: ${m.content}`).join('\n')
          : 'No saved memories yet.';
      emitActivity({
        id: evId,
        type: eventType,
        status: 'done',
        title: doneTitle,
        detail: `${r.memories.length} ${r.memories.length === 1 ? 'topic' : 'topics'}`,
        memoryTopic: 'All saved memories',
        memoryContent: summary.slice(0, 600),
        startedAt,
        endedAt,
      });
      return {
        isError: false,
        output: JSON.stringify({
          count: r.memories.length,
          memories: r.memories.map((m) => ({
            id: m.id,
            topic: m.title,
            content: m.content,
            category: m.category,
          })),
        }),
      };
    }

    if (name === 'read_memory') {
      const query = typeof args.topic === 'string' ? args.topic : '';
      const r = await readMemoryRest(verifiedUser.idToken, verifiedUser.uid, query, {
        emailVerified: verifiedUser.emailVerified,
      });
      const endedAt = new Date().toISOString();
      console.info(`[AI-TIMELINE] read_memory("${query}") HTTP ${r.status} | ok=${r.ok} | found=${Boolean(r.memory)}`);
      if (!r.ok) {
        emitActivity({
          id: evId,
          type: eventType,
          status: 'error',
          title: failTitle,
          detail: r.error || `HTTP ${r.status}`,
          memoryTopic: query,
          startedAt,
          endedAt,
        });
        return { isError: true, output: JSON.stringify({ error: r.error }) };
      }
      if (!r.memory) {
        emitActivity({
          id: evId,
          type: eventType,
          status: 'done',
          title: 'Checked memory',
          detail: `No match for "${query}"`,
          memoryTopic: query,
          startedAt,
          endedAt,
        });
        return { isError: false, output: JSON.stringify({ found: false, matches: [] }) };
      }
      emitActivity({
        id: evId,
        type: eventType,
        status: 'done',
        title: doneTitle,
        detail: r.memory.title || query,
        memoryTopic: r.memory.title || query,
        memoryContent: r.memory.content,
        startedAt,
        endedAt,
      });
      return {
        isError: false,
        output: JSON.stringify({
          found: true,
          memory: {
            id: r.memory.id,
            topic: r.memory.title,
            content: r.memory.content,
            category: r.memory.category,
          },
          matches: r.matches.map((m) => ({
            id: m.id,
            topic: m.title,
            content: m.content,
          })),
        }),
      };
    }

    if (name === 'save_memory') {
      const topic = typeof args.topic === 'string' ? args.topic : '';
      const content = typeof args.content === 'string' ? args.content : '';
      const category =
        args.category === 'preference' ||
        args.category === 'project' ||
        args.category === 'workflow' ||
        args.category === 'fact'
          ? args.category
          : 'fact';
      const r = await saveMemoryRest(
        verifiedUser.idToken,
        verifiedUser.uid,
        {
          topic,
          content,
          category,
          assistantId,
        },
        { emailVerified: verifiedUser.emailVerified },
      );
      const endedAt = new Date().toISOString();
      console.info(
        `[AI-TIMELINE] save_memory("${topic}") HTTP ${r.status} | ok=${r.ok} | action=${r.action} | id=${r.memory?.id || 'none'}`,
      );
      if (!r.ok || !r.memory) {
        emitActivity({
          id: evId,
          type: eventType,
          status: 'error',
          title: failTitle,
          detail: r.error || `HTTP ${r.status}`,
          memoryTopic: topic,
          startedAt,
          endedAt,
        });
        return { isError: true, output: JSON.stringify({ error: r.error || 'Save failed' }) };
      }
      emitActivity({
        id: evId,
        type: eventType,
        status: 'done',
        title: r.action === 'updated' ? 'Updated memory' : doneTitle,
        detail: `${r.memory.title || topic}: ${r.memory.content}`,
        memoryTopic: r.memory.title || topic,
        memoryContent: r.memory.content,
        startedAt,
        endedAt,
      });
      emitSse({ type: 'memory_sync', action: r.action, id: r.memory.id });
      return {
        isError: false,
        output: JSON.stringify({
          saved: true,
          action: r.action,
          id: r.memory.id,
          topic: r.memory.title,
          content: r.memory.content,
        }),
      };
    }

    if (name === 'delete_memory') {
      const topic = typeof args.topic === 'string' ? args.topic : '';
      const r = await deleteMemoryRest(verifiedUser.idToken, verifiedUser.uid, topic, {
        emailVerified: verifiedUser.emailVerified,
        fallbackMemories: memories,
      });
      const endedAt = new Date().toISOString();
      console.info(
        `[AI-TIMELINE] delete_memory("${topic}") HTTP ${r.status} | ok=${r.ok} | deletedId=${r.deletedId || 'none'}`,
      );
      if (!r.ok) {
        emitActivity({
          id: evId,
          type: eventType,
          status: 'error',
          title: failTitle,
          detail: r.error || `HTTP ${r.status}`,
          memoryTopic: topic,
          startedAt,
          endedAt,
        });
        return { isError: true, output: JSON.stringify({ error: r.error }) };
      }
      emitActivity({
        id: evId,
        type: eventType,
        status: 'done',
        title: doneTitle,
        detail: r.deletedTopic || topic,
        memoryTopic: r.deletedTopic || topic,
        startedAt,
        endedAt,
      });
      emitSse({ type: 'memory_sync', action: 'deleted', id: r.deletedId });
      return {
        isError: false,
        output: JSON.stringify({ deleted: true, id: r.deletedId, topic: r.deletedTopic }),
      };
    }

    emitActivity({
      id: evId,
      type: 'tool_call',
      status: 'error',
      title: 'Unknown tool',
      detail: name,
      startedAt,
      endedAt: new Date().toISOString(),
    });
    return { isError: true, output: JSON.stringify({ error: `Unknown tool: ${name}` }) };
  };

  try {
    let streamRetried = false;
    let currentInput: unknown = inputPayload;
    let combineSearchAndMemory = wantsGoogleSearchTool && allowMemoryTools && likelyMemoryPrompt;
    let activeGoogleSearchEventId: string | null = null;
    let activeGoogleSearchStartedAt = '';
    let activeGoogleSearchQueries: string[] = [];

    const maxIterations = 4;
    for (let iter = 0; iter < maxIterations; iter++) {
      if (clientClosed) break;

      const includeSearch = wantsGoogleSearchTool && iter === 0;
      const includeMemory = allowMemoryTools && (!includeSearch || combineSearchAndMemory);
      const tools = buildToolsForAttempt(includeSearch, includeMemory);

      let stream: unknown;
      try {
        stream = await createInteractionWithFallback({
          model: 'gemini-helium',
          input: currentInput,
          system_instruction: systemInstruction,
          ...(tools.length > 0 ? { tools } : {}),
          generation_config: { thinking_summaries: 'auto' },
          stream: true,
          store: false,
          preferFallback: body.preferFallback === true || streamRetried,
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err ?? '');
        if (combineSearchAndMemory && /400|not supported|invalid tool|cannot combine|tool/i.test(errMsg)) {
          console.warn('[AI-TIMELINE] Combined search + function tools unsupported; retrying with search only.');
          combineSearchAndMemory = false;
          stream = await createInteractionWithFallback({
            model: 'gemini-helium',
            input: currentInput,
            system_instruction: systemInstruction,
            tools: [{ type: 'google_search' }],
            generation_config: { thinking_summaries: 'auto' },
            stream: true,
            store: false,
            preferFallback: body.preferFallback === true,
          });
        } else {
          throw err;
        }
      }

      const pendingFunctionCalls: Array<{
        id: string;
        name: string;
        arguments: Record<string, unknown>;
      }> = [];
      const activeFuncCallsByIndex = new Map<
        number,
        { id: string; name: string; rawArgs: string; parsedArgs: Record<string, unknown> }
      >();
      let lastThoughtSignature: string | undefined;
      let thoughtTextBuffer = '';
      let thoughtEventId = `thought_${iter}_${Date.now().toString(36)}`;
      let thoughtStartedAt = '';
      let sawThoughtSummary = false;
      let sawThoughtSignatureOnly = false;
      let iterAssistantText = '';

      for await (const event of stream as any) {
        if (clientClosed) break;

        if (event.event_type === 'step.start') {
          const st = event.step?.type;
          const idx = typeof event.index === 'number' ? event.index : -1;
          if (st === 'thought') {
            thoughtTextBuffer = '';
            thoughtEventId = `thought_${iter}_${Date.now().toString(36)}`;
            thoughtStartedAt = new Date().toISOString();
          } else if (st === 'google_search_call') {
            hasGoogleSearchActivity = true;
            activeGoogleSearchEventId = `gsearch_${iter}_${Date.now().toString(36)}`;
            activeGoogleSearchStartedAt = new Date().toISOString();
            activeGoogleSearchQueries = [];
          } else if (st === 'function_call' && typeof event.step?.name === 'string') {
            const fcId =
              typeof event.step.id === 'string' && event.step.id
                ? event.step.id
                : `call_${iter}_${idx}_${Date.now().toString(36)}`;
            const initialArgs =
              event.step.arguments && typeof event.step.arguments === 'object'
                ? (event.step.arguments as Record<string, unknown>)
                : {};
            activeFuncCallsByIndex.set(idx, {
              id: fcId,
              name: event.step.name,
              rawArgs: '',
              parsedArgs: initialArgs,
            });
          }
        } else if (event.event_type === 'step.delta' && event.delta) {
          const d = event.delta;
          const idx = typeof event.index === 'number' ? event.index : -1;
          if (d.type === 'text' && typeof d.text === 'string' && d.text.length > 0) {
            sentAnyText = true;
            iterAssistantText += d.text;
            emitSse({ type: 'delta', text: d.text });
          } else if (d.type === 'arguments_delta' && typeof d.arguments === 'string') {
            const entry = activeFuncCallsByIndex.get(idx);
            if (entry) {
              entry.rawArgs += d.arguments;
            }
          } else if (d.type === 'thought_summary' && d.content?.type === 'text' && typeof d.content.text === 'string') {
            const chunk = d.content.text;
            if (chunk.trim()) {
              sawThoughtSummary = true;
              thoughtTextBuffer += chunk;
              const headline = thoughtTextBuffer.split('\n')[0].replace(/^\*+|\*+$/g, '').trim().slice(0, 72) || 'Thinking';
              emitActivity({
                id: thoughtEventId,
                type: 'thought',
                status: 'running',
                title: headline,
                detail: thoughtTextBuffer.trim().slice(0, 1200),
                startedAt: thoughtStartedAt || new Date().toISOString(),
              });
            }
          } else if (d.type === 'thought_signature') {
            sawThoughtSignatureOnly = true;
            if (typeof d.signature === 'string' && d.signature) {
              lastThoughtSignature = d.signature;
            }
          } else if (d.type === 'google_search_call' && Array.isArray(d.arguments?.queries)) {
            hasGoogleSearchActivity = true;
            const qs = d.arguments.queries.filter((q: unknown): q is string => typeof q === 'string' && q.trim().length > 0);
            if (qs.length > 0) {
              activeGoogleSearchQueries = Array.from(new Set([...activeGoogleSearchQueries, ...qs]));
              if (!activeGoogleSearchEventId) {
                activeGoogleSearchEventId = `gsearch_${iter}_${Date.now().toString(36)}`;
                activeGoogleSearchStartedAt = new Date().toISOString();
              }
              emitActivity({
                id: activeGoogleSearchEventId,
                type: 'search',
                status: 'running',
                title: 'Searching the web',
                detail: activeGoogleSearchQueries.join(' · ').slice(0, 240),
                startedAt: activeGoogleSearchStartedAt,
              });
            }
          } else if (d.type === 'google_search_result') {
            hasGoogleSearchActivity = true;
            if (Array.isArray(d.result)) {
              for (const r of d.result) {
                if (typeof r?.search_suggestions === 'string' && r.search_suggestions.trim()) {
                  latestSearchSuggestionsHtml = r.search_suggestions.trim().slice(0, 12000);
                  emitSse({ type: 'search_suggestions', html: latestSearchSuggestionsHtml });
                }
              }
            }
            if (d.is_error === true && activeGoogleSearchEventId) {
              emitActivity({
                id: activeGoogleSearchEventId,
                type: 'search',
                status: 'error',
                title: 'Web search failed',
                detail: activeGoogleSearchQueries.join(' · ') || 'Google Search returned an error.',
                startedAt: activeGoogleSearchStartedAt || new Date().toISOString(),
                endedAt: new Date().toISOString(),
              });
            }
          } else if (Array.isArray(d.annotations)) {
            for (const ann of d.annotations) {
              if (ann?.type === 'url_citation' && typeof ann.url === 'string') {
                collectedSources.push({
                  url: ann.url,
                  title: typeof ann.title === 'string' ? ann.title : undefined,
                });
              }
            }
          }
        } else if (event.event_type === 'step.stop') {
          const idx = typeof event.index === 'number' ? event.index : -1;
          const activeFc = activeFuncCallsByIndex.get(idx);
          if (activeFc) {
            let finalArgs = activeFc.parsedArgs;
            if (activeFc.rawArgs.trim()) {
              try {
                const parsed = JSON.parse(activeFc.rawArgs);
                if (parsed && typeof parsed === 'object') {
                  finalArgs = parsed as Record<string, unknown>;
                }
              } catch {
                // Keep initialArgs if delta JSON was malformed
              }
            }
            if (!pendingFunctionCalls.some((p) => p.id === activeFc.id)) {
              pendingFunctionCalls.push({
                id: activeFc.id,
                name: activeFc.name,
                arguments: finalArgs,
              });
            }
            activeFuncCallsByIndex.delete(idx);
          } else if (thoughtTextBuffer.trim()) {
            const headline = thoughtTextBuffer.split('\n')[0].replace(/^\*+|\*+$/g, '').trim().slice(0, 72) || 'Thought process';
            emitActivity({
              id: thoughtEventId,
              type: 'thought',
              status: 'done',
              title: headline,
              detail: thoughtTextBuffer.trim().slice(0, 1200),
              startedAt: thoughtStartedAt || new Date().toISOString(),
              endedAt: new Date().toISOString(),
            });
          }
        } else if (event.event_type === 'step.completed' && event.step) {
          const step = event.step;
          if (step.type === 'thought' && Array.isArray(step.summary)) {
            const text = step.summary
              .map((s: any) => (s?.type === 'text' && typeof s.text === 'string' ? s.text : ''))
              .join('')
              .trim();
            if (text) {
              sawThoughtSummary = true;
              const headline = text.split('\n')[0].replace(/^\*+|\*+$/g, '').trim().slice(0, 72) || 'Thought process';
              emitActivity({
                id: thoughtEventId,
                type: 'thought',
                status: 'done',
                title: headline,
                detail: text.slice(0, 1200),
                startedAt: thoughtStartedAt || new Date().toISOString(),
                endedAt: new Date().toISOString(),
              });
            }
          } else if (step.type === 'google_search_call' && Array.isArray(step.arguments?.queries)) {
            hasGoogleSearchActivity = true;
            const qs = step.arguments.queries.filter((q: unknown): q is string => typeof q === 'string' && q.trim().length > 0);
            if (qs.length > 0) {
              activeGoogleSearchQueries = Array.from(new Set([...activeGoogleSearchQueries, ...qs]));
              if (!activeGoogleSearchEventId) {
                activeGoogleSearchEventId = `gsearch_${iter}_${Date.now().toString(36)}`;
                activeGoogleSearchStartedAt = new Date().toISOString();
              }
            }
          } else if (step.type === 'google_search_result') {
            hasGoogleSearchActivity = true;
            if (Array.isArray(step.result)) {
              for (const r of step.result) {
                if (typeof r?.search_suggestions === 'string' && r.search_suggestions.trim()) {
                  latestSearchSuggestionsHtml = r.search_suggestions.trim().slice(0, 12000);
                  emitSse({ type: 'search_suggestions', html: latestSearchSuggestionsHtml });
                }
              }
            }
            if (step.is_error === true) {
              emitActivity({
                id: activeGoogleSearchEventId || `gsearch_err_${Date.now().toString(36)}`,
                type: 'search',
                status: 'error',
                title: 'Web search failed',
                detail: activeGoogleSearchQueries.join(' · ') || 'Google Search returned an error.',
                startedAt: activeGoogleSearchStartedAt || new Date().toISOString(),
                endedAt: new Date().toISOString(),
              });
              activeGoogleSearchEventId = null;
            }
          } else if (step.type === 'function_call' && typeof step.name === 'string') {
            pendingFunctionCalls.push({
              id: typeof step.id === 'string' && step.id ? step.id : `call_${Date.now().toString(36)}_${pendingFunctionCalls.length}`,
              name: step.name,
              arguments: step.arguments && typeof step.arguments === 'object' ? step.arguments : {},
            });
          } else {
            for (const src of extractSourcesFromInteraction({ steps: [step] })) {
              collectedSources.push(src);
            }
          }
        } else if (event.event_type === 'interaction.completed') {
          if (
            !sentAnyText &&
            typeof event.interaction?.output_text === 'string' &&
            event.interaction.output_text.trim().length > 0
          ) {
            sentAnyText = true;
            iterAssistantText += event.interaction.output_text;
            emitSse({ type: 'delta', text: event.interaction.output_text });
          }
          if (event.interaction) {
            for (const src of extractSourcesFromInteraction(event.interaction)) {
              collectedSources.push(src);
            }
            // Also pick up any function_call steps surfaced only in interaction.completed
            if (Array.isArray(event.interaction.steps)) {
              for (const s of event.interaction.steps) {
                if (s?.type === 'function_call' && typeof s.name === 'string') {
                  const cid = typeof s.id === 'string' && s.id ? s.id : `call_${pendingFunctionCalls.length}`;
                  if (!pendingFunctionCalls.some((p) => p.id === cid)) {
                    pendingFunctionCalls.push({
                      id: cid,
                      name: s.name,
                      arguments: s.arguments && typeof s.arguments === 'object' ? s.arguments : {},
                    });
                  }
                }
              }
            }
          }
        } else if (event.event_type === 'error') {
          const errText = extractReadableError(
            new Error(
              'error' in event && event.error && typeof event.error === 'object' && 'message' in event.error
                ? String((event.error as { message?: unknown }).message)
                : 'AI stream returned an error.',
            ),
          );
          if (!sentAnyText && !streamRetried && !clientClosed) {
            streamRetried = true;
            console.warn('[AI-TIMELINE] transient pre-text stream error, retrying with fallback:', errText);
            break;
          }
          console.error('[AI-TIMELINE] stream error:', errText);
          emitSse({ type: 'error', error: errText });
          if (!clientClosed) res.end();
          return;
        }
      }

      if (!sawThoughtSummary && sawThoughtSignatureOnly) {
        console.info('[AI-TIMELINE] thought step received (signature only — no text summary returned by model)');
      }

      // Finalize Google Search activity event if it ran during this iteration
      if (wantsGoogleSearchTool && !usedTavilyGrounding && activeGoogleSearchEventId) {
        const currentSources = dedupeSources(collectedSources);
        console.info(
          `[AI-TIMELINE] Google Search done | queries=${JSON.stringify(activeGoogleSearchQueries)} | urls=${JSON.stringify(currentSources.map((s) => s.url))}`,
        );
        emitActivity({
          id: activeGoogleSearchEventId,
          type: 'search',
          status: currentSources.length > 0 ? 'done' : 'error',
          title: currentSources.length > 0 ? 'Searched the web' : 'Web search returned no sources',
          detail: activeGoogleSearchQueries.join(' · ') || message.slice(0, 160),
          ...(currentSources.length > 0 ? { results: currentSources } : {}),
          ...(latestSearchSuggestionsHtml ? { searchSuggestionsHtml: latestSearchSuggestionsHtml } : {}),
          startedAt: activeGoogleSearchStartedAt || new Date().toISOString(),
          endedAt: new Date().toISOString(),
        });
        activeGoogleSearchEventId = null;
      }

      // If no function calls were requested and we got text (or hit retry), stop looping
      if (pendingFunctionCalls.length === 0) {
        if (streamRetried && !sentAnyText && iter === 0) {
          continue;
        }
        break;
      }

      // Execute every requested memory tool call for real and feed results back to the model
      const steps = toStepList(currentInput);
      if (lastThoughtSignature) {
        steps.push({ type: 'thought', signature: lastThoughtSignature });
      }
      if (iterAssistantText.trim()) {
        steps.push({ type: 'model_output', content: [{ type: 'text', text: iterAssistantText }] });
      }
      for (const fc of pendingFunctionCalls) {
        steps.push({
          type: 'function_call',
          id: fc.id,
          name: fc.name,
          arguments: fc.arguments,
        });
      }
      for (const fc of pendingFunctionCalls) {
        const result = await executeMemoryTool(fc.id, fc.name, fc.arguments);
        steps.push({
          type: 'function_result',
          call_id: fc.id,
          name: fc.name,
          is_error: result.isError,
          result: result.output,
        });
      }
      currentInput = steps;
    }

    if (!clientClosed) {
      if (!sentAnyText) {
        emitSse({ type: 'error', error: 'No response was returned by the AI service. Please try again.' });
      } else {
        const finalSources = dedupeSources(collectedSources);
        if (needsLiveSearch && !usedTavilyGrounding) {
          if (!hasGoogleSearchActivity && finalSources.length === 0 && searchUnavailableNotice) {
            emitActivity({
              id: `gsearch_unavailable_${Date.now().toString(36)}`,
              type: 'search',
              status: 'error',
              title: 'Web search failed',
              detail: searchUnavailableNotice,
              startedAt: new Date().toISOString(),
              endedAt: new Date().toISOString(),
            });
          }
          emitSse({
            type: 'search_status',
            active: false,
            used: finalSources.length > 0,
            provider: 'gemini_google_search',
            ...(finalSources.length === 0 && searchUnavailableNotice
              ? { error: searchUnavailableNotice }
              : {}),
          });
        }
        if (finalSources.length > 0 && finalSources.length !== emittedSourceCount) {
          emitSse({ type: 'sources', sources: finalSources });
        }
        emitSse({ type: 'done' });
      }
      res.end();
    }
  } catch (err) {
    const errorText = extractReadableError(err);
    console.error('[AI-TIMELINE] /api/chat error:', err);
    emitSse({ type: 'error', error: errorText });
    if (!clientClosed) res.end();
  }
});

// Project IDE coding assistant endpoint
app.post('/api/ide/assist', async (req, res) => {
  if (getApiKeys().length === 0) {
    res.status(503).json({ error: 'Server AI credentials are not configured yet.' });
    return;
  }

  const body = req.body ?? {};
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const action = (
    ['chat', 'generate', 'explain', 'debug', 'refactor', 'suggest'].includes(body.action)
      ? body.action
      : 'chat'
  ) as IdeAssistAction;
  const assistantId = safeAssistantId(body.assistantId);
  const assistantAccess = safeAssistantAccess(body.assistantAccess);
  const customNames = safeCustomNames(body);
  const activeDisplayName = resolveAssistantDisplayName(assistantId, customNames);
  const projectName = typeof body.projectName === 'string' ? body.projectName.slice(0, 80) : 'project';
  const activeFilePath =
    typeof body.activeFilePath === 'string' ? body.activeFilePath.slice(0, 200) : '';
  const activeFileContent =
    typeof body.activeFileContent === 'string' ? body.activeFileContent.slice(0, 30000) : '';
  const selectedCode =
    typeof body.selectedCode === 'string' ? body.selectedCode.slice(0, 8000) : '';
  const projectFilesSummary = Array.isArray(body.projectFiles)
    ? body.projectFiles
        .filter((f: unknown) => typeof f === 'string')
        .slice(0, 40)
        .join(', ')
    : '';
  const memories = sanitizeMemories(body.memories);

  if (!prompt && action === 'chat') {
    res.status(400).json({ error: 'Please describe what you want to build or change.' });
    return;
  }

  const expectsFullCode = action === 'generate' || action === 'debug' || action === 'refactor';

  const systemInstruction = [
    buildAssistantSystemInstruction({
      assistantId,
      addressMeAs: typeof body.addressMeAs === 'string' ? body.addressMeAs.slice(0, 40) : '',
      responseStyle: 'direct',
      replyLanguage: 'Match my language',
      memories,
      useMemory: body.useMemory !== false,
      jarvisName: customNames.jarvisName,
      haniaName: customNames.haniaName,
      assistantAccess,
    }),
    `You are operating inside the ${activeDisplayName} Project IDE for project "${projectName}".`,
    expectsFullCode
      ? 'When proposing edits for the active file, include a brief explanation followed by the COMPLETE updated file wrapped in a single fenced code block labeled with the file language. Never omit unchanged lines with comments.'
      : 'Give concise, actionable engineering guidance with small fenced code examples when useful.',
  ].join('\n\n');

  const userTask = [
    `Action: ${action.toUpperCase()}`,
    `Project files: ${projectFilesSummary || '(none listed)'}`,
    activeFilePath ? `Active file: ${activeFilePath}` : 'Active file: none',
    selectedCode ? `Selected snippet:\n\`\`\`\n${selectedCode}\n\`\`\`` : '',
    activeFileContent ? `Current file content:\n\`\`\`\n${activeFileContent}\n\`\`\`` : '',
    `Request: ${prompt || `Please ${action} the active file or selected snippet.`}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const interaction: any = await createInteractionWithFallback({
      model: 'gemini-helium',
      input: userTask,
      system_instruction: systemInstruction,
      store: false,
      preferFallback: body.preferFallback === true,
    });

    const text = (interaction.output_text || '').trim();
    let proposedCode: string | null = null;
    if (expectsFullCode && activeFilePath) {
      const codeMatch = text.match(/```[\w.+-]*\n([\s\S]*?)```/);
      if (codeMatch && codeMatch[1].trim().length > 0) {
        proposedCode = codeMatch[1].replace(/\n$/, '');
      }
    }

    res.json({
      reply: text,
      proposedCode,
      summary: `${action.charAt(0).toUpperCase() + action.slice(1)} complete for ${activeFilePath || projectName}`,
    });
  } catch (err) {
    const errorText = extractReadableError(err);
    console.error('[api/ide/assist] error:', err);
    res.status(502).json({ error: errorText });
  }
});

// Gemini TTS endpoint (unary WAV audio for distinct male/female voices)
app.post('/api/tts', async (req, res) => {
  if (getApiKeys().length === 0) {
    res.status(503).json({ error: 'Server AI credentials are not configured yet.' });
    return;
  }

  const body = req.body ?? {};
  const rawText = typeof body.text === 'string' ? body.text : '';
  const cleaned = rawText
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/[#*_`>]/g, '')
    .trim()
    .slice(0, 1200);

  if (!cleaned) {
    res.status(400).json({ error: 'Text is required for speech synthesis.' });
    return;
  }

  const assistantId = safeAssistantId(body.assistantId);
  const voice = safeVoiceName(body.voice, assistantId);
  const style = ASSISTANT_PROFILES[assistantId].voiceStyle;
  const cacheKey = `${assistantId}:${voice}:${cleaned}`;

  const cached = getCachedTtsAudio(cacheKey);
  if (cached) {
    res.json({ audioBase64: cached.audioBase64, mimeType: 'audio/wav', voice: cached.voice, cached: true });
    return;
  }

  try {
    let synthesisPromise = ttsInFlightSynthesis.get(cacheKey);
    if (!synthesisPromise) {
      synthesisPromise = (async () => {
        let lastErr: unknown = null;
        for (const key of getApiKeys()) {
          for (const model of ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts']) {
            try {
              const audioClient = new GoogleGenAI({
                apiKey: key,
                apiVersion: 'v1beta',
                httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
              });
              const interaction: any = await audioClient.interactions.create({
                model,
                input: [
                  {
                    type: 'text',
                    text: cleaned,
                    annotations: [{ type: 'speech_metadata', style }],
                  },
                ],
                response_format: { type: 'audio' },
                generation_config: {
                  speech_config: [{ language: 'en-US', voice }],
                },
                store: false,
              });

              const audioData = interaction.output_audio?.data;
              if (audioData && typeof audioData === 'string') {
                setCachedTtsAudio(cacheKey, audioData, voice);
                lastHealthyTtsModel = model;
                return audioData;
              }
            } catch (err) {
              lastErr = err;
            }
          }
        }
        throw lastErr || new Error('No audio returned from speech synthesizer.');
      })().finally(() => {
        ttsInFlightSynthesis.delete(cacheKey);
      });
      ttsInFlightSynthesis.set(cacheKey, synthesisPromise);
    }

    const audioData = await synthesisPromise;
    res.json({ audioBase64: audioData, mimeType: 'audio/wav', voice });
  } catch (err) {
    if (err instanceof TtsQuotaCooldownError) {
      res.json({
        audioBase64: null,
        mimeType: null,
        voice,
        fallback: 'browser',
        quotaExhausted: true,
        retryAfterSeconds: err.retryAfterSeconds,
        error: err.message,
      });
      return;
    }
    if (isQuotaOrRateLimitError(err)) {
      const retryMs = parseRetryAfterMs(err) ?? 60_000;
      const retryAfterSeconds = Math.max(1, Math.ceil(retryMs / 1000));
      console.warn(
        `[api/tts] All Gemini TTS keys/models are rate-limited; falling back to device speech (retry in ~${retryAfterSeconds}s).`,
      );
      res.json({
        audioBase64: null,
        mimeType: null,
        voice,
        fallback: 'browser',
        quotaExhausted: true,
        retryAfterSeconds,
        error: extractReadableError(err),
      });
      return;
    }
    const errorText = extractReadableError(err);
    console.error('[api/tts] error:', errorText);
    res.status(502).json({ error: errorText });
  }
});

// Mint a single-use, short-lived constrained ephemeral token for direct Gemini Live Voice WebSocket
// Works on Vercel serverless functions (which cannot hold persistent WS upgrades) without exposing API keys.
app.post('/api/live-token', async (req, res) => {
  const keys = getApiKeys();
  if (keys.length === 0) {
    res.status(503).json({ error: 'Server AI credentials are not configured yet. Please add GEMINI_API_KEY in Vercel environment variables.' });
    return;
  }

  const body = req.body ?? {};
  const assistantId = safeAssistantId(body.assistantId);
  const assistantAccess = safeAssistantAccess(body.assistantAccess);
  const customNames = safeCustomNames(body);
  const voiceName = safeVoiceName(body.voice, assistantId);
  const addressMeAs =
    typeof body.addressMeAs === 'string' ? body.addressMeAs.slice(0, 40) : 'Boss';
  const replyLanguage =
    typeof body.replyLanguage === 'string' ? body.replyLanguage.slice(0, 40) : 'Match my language';
  const memories = sanitizeMemories(body.memories);
  const useMemory = body.useMemory !== false;
  const historySummary =
    typeof body.historySummary === 'string' ? body.historySummary.slice(0, 3000) : '';

  const baseInstruction = buildAssistantSystemInstruction({
    assistantId,
    addressMeAs,
    responseStyle: 'friendly',
    replyLanguage,
    memories,
    useMemory,
    liveVoice: true,
    jarvisName: customNames.jarvisName,
    haniaName: customNames.haniaName,
    assistantAccess,
  });

  const systemInstruction = historySummary
    ? `${baseInstruction}\n\nRecent shared conversation context:\n${historySummary}`
    : baseInstruction;

  const model = 'models/gemini-4-live';
  const expireTime = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const newSessionExpireTime = new Date(Date.now() + 2 * 60 * 1000).toISOString();

  let lastError: unknown = null;
  for (let i = 0; i < Math.min(keys.length, 4); i++) {
    const key = keys[i];
    try {
      const client = new GoogleGenAI({
        apiKey: key,
        apiVersion: 'v1beta',
        httpOptions: {
          timeout: 12000,
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });
      const token = await client.authTokens.create({
        config: {
          uses: 1,
          expireTime,
          newSessionExpireTime,
          liveConnectConstraints: {
            model,
            config: {
              responseModalities: [Modality.AUDIO],
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
              systemInstruction: {
                parts: [{ text: systemInstruction }],
              },
            },
          },
        },
      });
      if (!token?.name) {
        throw new Error('Empty live session token returned.');
      }
      res.json({
        token: token.name,
        wsUrl:
          'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained',
        model,
        assistantId,
        voice: voiceName,
      });
      return;
    } catch (err) {
      lastError = err;
      console.warn(
        `[GeminiMultiKey] live-token key #${i + 1} (${key.slice(0, 6)}...) failed:`,
        extractReadableError(err),
      );
    }
  }

  const errorText = extractReadableError(lastError || new Error('Unable to create live voice session token.'));
  console.error('[api/live-token] error:', errorText);
  res.status(502).json({ error: errorText });
});

// Automatic AI task & dual-persona long-term memory CRUD analyzer across conversations
app.post('/api/workspace/analyze', async (req, res) => {
  if (getApiKeys().length === 0) {
    res.status(503).json({ error: 'Server AI credentials are not configured yet.', tasks: [], memories: [], operations: [], forgetTargets: [] });
    return;
  }

  const body = req.body ?? {};
  const userMessage = typeof body.userMessage === 'string' ? body.userMessage.trim().slice(0, 6000) : '';
  const assistantReply = typeof body.assistantReply === 'string' ? body.assistantReply.trim().slice(0, 6000) : '';
  const transcript = typeof body.transcript === 'string' ? body.transcript.trim().slice(0, 10000) : '';
  const assistantId = safeAssistantId(body.assistantId);
  const customNames = safeCustomNames(body);
  const activeDisplayName = resolveAssistantDisplayName(assistantId, customNames);
  const captureMemory = body.captureMemory !== false;
  const captureTasks = body.captureTasks !== false;
  const existingTasks = Array.isArray(body.existingTasks)
    ? body.existingTasks.filter((t: unknown): t is string => typeof t === 'string').slice(0, 30)
    : [];
  const structuredExisting = sanitizeMemories(body.existingMemoryItems);
  const legacyExistingStrings: string[] = Array.isArray(body.existingMemories)
    ? body.existingMemories.filter((m: unknown): m is string => typeof m === 'string').slice(0, 40)
    : [];

  if (!transcript && !userMessage && !assistantReply) {
    res.status(400).json({ error: 'Conversation text is required.', tasks: [], memories: [], operations: [], forgetTargets: [] });
    return;
  }

  const clientNowIso =
    typeof body.clientNowIso === 'string' && !Number.isNaN(new Date(body.clientNowIso).getTime())
      ? new Date(body.clientNowIso).toISOString()
      : new Date().toISOString();
  const clientLocalTime =
    typeof body.clientLocalTime === 'string' ? body.clientLocalTime.trim().slice(0, 100) : clientNowIso;
  const clientTzOffsetMinutes =
    typeof body.clientTzOffsetMinutes === 'number' && Number.isFinite(body.clientTzOffsetMinutes)
      ? body.clientTzOffsetMinutes
      : 0;
  const tzSign = clientTzOffsetMinutes <= 0 ? '+' : '-';
  const absOff = Math.abs(Math.round(clientTzOffsetMinutes));
  const tzOffsetLabel = `UTC${tzSign}${String(Math.floor(absOff / 60)).padStart(2, '0')}:${String(absOff % 60).padStart(2, '0')}`;

  const existingTaskItems = Array.isArray(body.existingTaskItems)
    ? body.existingTaskItems
        .filter(
          (t: unknown): t is { id: string; text: string; dueAt?: string; done?: boolean } =>
            Boolean(t) &&
            typeof t === 'object' &&
            typeof (t as { id?: unknown }).id === 'string' &&
            typeof (t as { text?: unknown }).text === 'string',
        )
        .slice(0, 30)
    : [];
  const existingTaskContext =
    existingTaskItems.length > 0
      ? existingTaskItems
          .map(
            (t: { id: string; text: string; dueAt?: string; done?: boolean }) =>
              `- [id=${t.id}] [done=${Boolean(t.done)}] ${t.text}${t.dueAt ? ` (dueAt=${t.dueAt})` : ''}`,
          )
          .join('\n')
      : existingTasks.map((t: string) => `- ${t}`).join('\n');

  const existingMemoryContext =
    structuredExisting.length > 0
      ? structuredExisting
          .map(
            (m) =>
              `- [id=${m.id}] [scope=${m.scope || 'shared'}] [persona=${m.ownerPersona || m.sourceAssistant}] [section=${m.section || 'you'}] [category=${m.category}] ${m.title ? `${m.title}: ` : ''}${m.content}`,
          )
          .join('\n')
      : legacyExistingStrings.map((s: string) => `- ${s}`).join('\n');

  const systemInstruction = [
    `You are the strict dual-persona memory CRUD, task, and reminder scheduler for ${activeDisplayName}.`,
    `CURRENT USER TIME: ${clientLocalTime} (timezone offset ${tzOffsetLabel}, exact UTC ISO: ${clientNowIso}).`,
    'Inspect the conversation turn and return strict JSON with: "tasks", "taskUpdates", "operations", "memories", and "forgetTargets".',
    captureTasks
      ? [
          'TASKS & REMINDERS RULES (CRITICAL):',
          '- Extract concrete, actionable follow-up tasks or reminders the user asks to remember/do/schedule (max 3). Skip vague ideas or exact duplicates already in Existing Tasks.',
          '- IMPORTANT: Even if the Assistant reply says "Done, I set your reminder", you are the tool that actually creates it — you MUST STILL emit the task in `tasks` unless it is already listed under Existing Tasks!',
          '- Keep each task `text` concise (under 95 characters, action-oriented).',
          '- If the user mentions ANY time or relative duration (e.g. "in 2 minutes", "2 min baad", "ek minute baad", "aadha ghanta", "5:30 pm", "shaam 6 baje", "subah 9 baje", "kal 10 baje", "parso 11 baje"), compute the EXACT future UTC ISO-8601 timestamp using CURRENT USER TIME and timezone offset, and put it in `dueAt`! Example: if UTC is 2026-12-23T10:00:00.000Z and user says "2 min baad", set `dueAt` to "2026-12-23T10:02:00.000Z".',
          '- If NO time is mentioned, omit `dueAt` (or set empty string "").',
          '- REPEAT / DAILY REMINDERS: If the user asks for a recurring reminder ("daily", "every day", "har roz", "rozana", "roz 7 baje", "weekdays", "weekly", "har hafte"), set `repeat` to "daily", "weekdays", or "weekly" (otherwise "none").',
          '- Put a short readable label in `meta` if a reminder time is set (e.g. "Daily · 7:00 AM" or "Reminder · 5:30 PM").',
          '- TASK UPDATES: If the user asks to complete/done, reschedule, change repeat cadence, or delete an EXISTING task listed under Existing Tasks, emit an item in `taskUpdates` referencing its EXACT `id` with `action`: "complete", "reschedule" (with new ISO `dueAt` and optional `repeat`), or "delete".',
        ].join('\n')
      : 'TASKS RULES: Return empty "tasks" and "taskUpdates" arrays.',
    captureMemory
      ? [
          'MEMORY CRUD RULES (STRICT — FOLLOW EVERY RULE):',
          '- Emit structured "operations" (max 3) with action: "add", "update", or "delete".',
          '- Save ONLY durable facts the user explicitly states about themselves that remain true tomorrow (name, role, city, business, skills, preferences, active projects, goals).',
          '- ZERO INFERENCE: Never assume unstated labels. "mujhe React pasand hai" -> "User likes React", NOT "User is a frontend developer".',
          '- NO TEMPORARY STATE: Never save today\'s mood, tomorrow\'s meeting, reminders, alarms, greetings, one-off questions, or small talk into memories (reminders go into `tasks`, NOT `operations`!).',
          '- NEVER SAVE SECRETS/PII: Never save passwords, PINs, card numbers, CVVs, CNIC/ID numbers, API keys, or bank/IBAN details.',
          '- UPDATE EXISTING IN PLACE: If the user changes/corrects/expands an existing memory (e.g. city, name, role, project status), emit action="update" referencing its EXACT existing `id` instead of adding a duplicate!',
          '- DELETE: If the user says "bhool jao", "ye bhool jao", "forget", "remove", or "delete", emit action="delete" referencing its exact `id` (or `matchQuery` keywords).',
          '- SCOPES: Default `scope` to "shared" (both Jarvis and Hania know). Use `scope="personal"` with `ownerPersona="jarvis"` or `ownerPersona="hania"` ONLY when the user explicitly asks only one persona to remember it (e.g., "sirf Hania", "Jarvis only").',
          '- SECTIONS: Use `section="you"` for profile, name, city, role, preferences, interests. Use `section="area"` for projects, apps, workstreams, ongoing goals, workflows.',
          '- TITLES: Keep `title` short (1-4 words, max 40 chars), e.g., "Profile", "Location", "React App", "Daily Goal".',
          '- Skip duplicates already captured identically in Existing Memories. Return [] when nothing durable changed.',
          '- Also leave "memories" empty when operations already covers it; fill "forgetTargets" only with short delete keywords if any.',
        ].join('\n')
      : 'MEMORY CRUD RULES: Return empty "operations", "memories", and "forgetTargets" arrays.',
    'CONVERSATION TITLE RULE:',
    '- In "title", provide a clean, professional, concise 2 to 5 words title summarizing the topic of the conversation (e.g. "Web Push Notifications", "Website Bug Fixes", "Workout & Diet Plan", "React Performance"). Never copy the user message verbatim or output generic titles.',
  ].join('\n');

  const inputPayload = [
    transcript ? `Conversation transcript:\n${transcript}` : `User message:\n${userMessage}\n\nAssistant reply:\n${assistantReply}`,
    existingTaskContext ? `Existing Tasks:\n${existingTaskContext}` : 'Existing Tasks: (none yet)',
    existingMemoryContext ? `Existing Memories:\n${existingMemoryContext}` : 'Existing Memories: (none yet)',
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const interaction: any = await createInteractionWithFallback({
      model: 'gemini-helium',
      input: inputPayload,
      system_instruction: systemInstruction,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Concise 2-5 word AI-generated topic title' },
            tasks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  text: { type: 'string' },
                  meta: { type: 'string' },
                  dueAt: { type: 'string', description: 'UTC ISO-8601 timestamp if a reminder time was requested' },
                  repeat: { type: 'string', enum: ['none', 'daily', 'weekdays', 'weekly'] },
                },
                required: ['text'],
              },
            },
            taskUpdates: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  action: { type: 'string', enum: ['complete', 'reschedule', 'delete'] },
                  id: { type: 'string' },
                  dueAt: { type: 'string' },
                  repeat: { type: 'string', enum: ['none', 'daily', 'weekdays', 'weekly'] },
                },
                required: ['action', 'id'],
              },
            },
            operations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  action: { type: 'string', enum: ['add', 'update', 'delete'] },
                  id: { type: 'string' },
                  title: { type: 'string' },
                  content: { type: 'string' },
                  category: { type: 'string', enum: ['preference', 'project', 'fact', 'workflow'] },
                  scope: { type: 'string', enum: ['shared', 'personal'] },
                  ownerPersona: { type: 'string', enum: ['jarvis', 'hania'] },
                  section: { type: 'string', enum: ['you', 'area'] },
                  matchQuery: { type: 'string' },
                },
                required: ['action'],
              },
            },
            memories: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  content: { type: 'string' },
                  category: { type: 'string', enum: ['preference', 'project', 'fact', 'workflow'] },
                  scope: { type: 'string', enum: ['shared', 'personal'] },
                  ownerPersona: { type: 'string', enum: ['jarvis', 'hania'] },
                  section: { type: 'string', enum: ['you', 'area'] },
                },
                required: ['content', 'category'],
              },
            },
            forgetTargets: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: ['tasks', 'taskUpdates', 'operations', 'memories', 'forgetTargets'],
        },
      },
      store: false,
    });

    const rawText = (interaction.output_text || '{}').trim();
    const cleanedJson = rawText.replace(/^```(?:json)?\n?/i, '').replace(/\n?```$/i, '').trim();
    let parsed: {
      tasks?: unknown[];
      taskUpdates?: unknown[];
      operations?: unknown[];
      memories?: unknown[];
      forgetTargets?: unknown[];
    } = {};
    try {
      parsed = JSON.parse(cleanedJson) as typeof parsed;
    } catch {
      parsed = { tasks: [], taskUpdates: [], operations: [], memories: [], forgetTargets: [] };
    }

    const validRepeats = new Set<TaskRepeat>(['none', 'daily', 'weekdays', 'weekly']);
    const tasks = captureTasks && Array.isArray(parsed.tasks)
      ? parsed.tasks
          .filter(
            (item): item is { text: string; meta?: string; dueAt?: string; repeat?: string } =>
              Boolean(item) &&
              typeof item === 'object' &&
              typeof (item as { text?: unknown }).text === 'string',
          )
          .slice(0, 3)
          .map((t) => {
            let dueAt: string | undefined;
            if (typeof t.dueAt === 'string' && t.dueAt.trim()) {
              const d = new Date(t.dueAt.trim());
              if (!Number.isNaN(d.getTime())) dueAt = d.toISOString();
            }
            const repeat: TaskRepeat | undefined =
              typeof t.repeat === 'string' && validRepeats.has(t.repeat as TaskRepeat) && t.repeat !== 'none'
                ? (t.repeat as TaskRepeat)
                : undefined;
            return {
              text: t.text.trim().slice(0, 120),
              meta: typeof t.meta === 'string' && t.meta.trim() ? t.meta.trim().slice(0, 40) : undefined,
              ...(dueAt ? { dueAt } : {}),
              ...(repeat ? { repeat } : {}),
            };
          })
          .filter((t) => t.text.length >= 4)
      : [];

    const validTaskActions = new Set(['complete', 'reschedule', 'delete']);
    const taskUpdates = captureTasks && Array.isArray(parsed.taskUpdates)
      ? parsed.taskUpdates
          .filter(
            (item): item is { action: string; id: string; dueAt?: string; repeat?: string } =>
              Boolean(item) &&
              typeof item === 'object' &&
              typeof (item as { action?: unknown }).action === 'string' &&
              validTaskActions.has((item as { action: string }).action) &&
              typeof (item as { id?: unknown }).id === 'string' &&
              (item as { id: string }).id.trim().length > 0,
          )
          .slice(0, 5)
          .map((u) => {
            let dueAt: string | undefined;
            if (typeof u.dueAt === 'string' && u.dueAt.trim()) {
              const d = new Date(u.dueAt.trim());
              if (!Number.isNaN(d.getTime())) dueAt = d.toISOString();
            }
            const repeat: TaskRepeat | undefined =
              typeof u.repeat === 'string' && validRepeats.has(u.repeat as TaskRepeat)
                ? (u.repeat as TaskRepeat)
                : undefined;
            return {
              action: u.action as 'complete' | 'reschedule' | 'delete',
              id: u.id.trim().slice(0, 120),
              ...(dueAt ? { dueAt } : {}),
              ...(repeat ? { repeat } : {}),
            };
          })
      : [];

    const operations = captureMemory
      ? sanitizeMemoryOperations(parsed.operations, assistantId, 3)
      : [];

    const validCategories = new Set(['preference', 'project', 'fact', 'workflow']);
    const memories = captureMemory && Array.isArray(parsed.memories)
      ? parsed.memories
          .filter(
            (item): item is Record<string, unknown> =>
              Boolean(item) &&
              typeof item === 'object' &&
              typeof (item as { content?: unknown }).content === 'string',
          )
          .slice(0, 2)
          .map((m) => {
            const content = String(m.content).trim().slice(0, 320);
            const category = (typeof m.category === 'string' && validCategories.has(m.category)
              ? m.category
              : 'fact') as MemoryItem['category'];
            return {
              title: typeof m.title === 'string' && m.title.trim() ? m.title.trim().slice(0, 60) : deriveMemoryTitle(content, category),
              content,
              category,
              scope: (m.scope === 'personal' ? 'personal' : 'shared') as MemoryScope,
              ownerPersona: (m.ownerPersona === 'hania' || m.ownerPersona === 'jarvis' ? m.ownerPersona : assistantId) as AssistantId,
              section: (m.section === 'you' || m.section === 'area' ? m.section : inferMemorySection(category)) as MemorySection,
            };
          })
          .filter((m) => m.content.length >= 8 && isSafeDurableMemory(m.content))
      : [];

    const forgetTargets = Array.isArray(parsed.forgetTargets)
      ? parsed.forgetTargets
          .filter((item): item is string => typeof item === 'string' && item.trim().length >= 2)
          .slice(0, 3)
          .map((t) => t.trim().slice(0, 80))
      : [];

    const title =
      typeof (parsed as { title?: unknown })?.title === 'string' &&
      ((parsed as { title: string }).title.trim())
        ? (parsed as { title: string }).title.trim().slice(0, 45)
        : undefined;

    res.json({ title, tasks, taskUpdates, operations, memories, forgetTargets });
  } catch (err) {
    const errorText = extractReadableError(err);
    console.error('[api/workspace/analyze] error:', err);
    res.status(502).json({ error: errorText, tasks: [], taskUpdates: [], operations: [], memories: [], forgetTargets: [] });
  }
});

// Natural-language memory editor command ("Tell JARVIS what to change…")
app.post('/api/workspace/memory-command', async (req, res) => {
  if (getApiKeys().length === 0) {
    res.status(503).json({ error: 'Server AI credentials are not configured yet.', ops: [], reply: '' });
    return;
  }

  const body = req.body ?? {};
  const command = typeof body.command === 'string' ? body.command.trim().slice(0, 1000) : '';
  if (!command) {
    res.status(400).json({ error: 'Please type what you want to change in memory.', ops: [], reply: '' });
    return;
  }

  const assistantId = safeAssistantId(body.assistantId);
  const customNames = safeCustomNames(body);
  const jarvisName = resolveAssistantDisplayName('jarvis', customNames);
  const haniaName = resolveAssistantDisplayName('hania', customNames);
  const existingMemories = sanitizeMemories(body.existingMemories);

  const memoryListText =
    existingMemories.length > 0
      ? existingMemories
          .map(
            (m) =>
              `- [id=${m.id}] [scope=${m.scope || 'shared'}] [persona=${m.ownerPersona || m.sourceAssistant}] [section=${m.section || 'you'}] [category=${m.category}] ${m.title}: ${m.content}`,
          )
          .join('\n')
      : '(empty)';

  const systemInstruction = [
    `You are the memory manager for ${jarvisName} and ${haniaName}.`,
    'The user is editing their saved long-term memory using a direct command in Roman Urdu or English.',
    'Translate the command into exact JSON operations ("ops") and a single short confirmation line ("reply").',
    'RULES:',
    '- Supported actions: "add", "update", "delete".',
    '- For "update" or "delete", match the exact existing `id` whenever possible.',
    '- NEVER save passwords, card numbers, CNIC/ID numbers, API keys, or bank details. If requested, return empty ops and refuse politely in one short line.',
    '- Scopes: "shared" (default, both Jarvis and Hania know) or "personal" (`ownerPersona`: "jarvis" or "hania") when explicitly requested (e.g. "sirf Hania", "Hania only", "Jarvis personal").',
    '- Sections: "you" (profile, name, role, city, preferences, interests) or "area" (projects, goals, workflows, apps).',
    '- Titles: crisp 1-4 word labels (e.g. "Profile", "City", "React App").',
    '- Keep "reply" concise (one short sentence) in the same language as the user command.',
  ].join('\n');

  const inputPayload = `Current saved memories:\n${memoryListText}\n\nUser command:\n${command}`;

  try {
    const interaction: any = await createInteractionWithFallback({
      model: 'gemini-helium',
      input: inputPayload,
      system_instruction: systemInstruction,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            ops: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  action: { type: 'string', enum: ['add', 'update', 'delete'] },
                  id: { type: 'string' },
                  title: { type: 'string' },
                  content: { type: 'string' },
                  category: { type: 'string', enum: ['preference', 'project', 'fact', 'workflow'] },
                  scope: { type: 'string', enum: ['shared', 'personal'] },
                  ownerPersona: { type: 'string', enum: ['jarvis', 'hania'] },
                  section: { type: 'string', enum: ['you', 'area'] },
                  matchQuery: { type: 'string' },
                },
                required: ['action'],
              },
            },
            reply: { type: 'string' },
          },
          required: ['ops', 'reply'],
        },
      },
      store: false,
    });

    const rawText = (interaction.output_text || '{}').trim();
    const cleanedJson = rawText.replace(/^```(?:json)?\n?/i, '').replace(/\n?```$/i, '').trim();
    let parsed: { ops?: unknown[]; reply?: unknown } = {};
    try {
      parsed = JSON.parse(cleanedJson) as { ops?: unknown[]; reply?: unknown };
    } catch {
      parsed = { ops: [], reply: '' };
    }

    const ops = sanitizeMemoryOperations(parsed.ops, assistantId, 6);
    const reply =
      typeof parsed.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim().slice(0, 220)
        : ops.length > 0
          ? 'Memory updated.'
          : 'No memory change was made.';

    res.json({ ops, reply });
  } catch (err) {
    const errorText = extractReadableError(err);
    console.error('[api/workspace/memory-command] error:', err);
    res.status(502).json({ error: errorText, ops: [], reply: '' });
  }
});

// Dynamic AI-generated living welcome greetings & concise contextual quick buttons
app.post('/api/workspace/welcome', async (req, res) => {
  if (getApiKeys().length === 0) {
    res.status(503).json({ error: 'Server AI credentials are not configured yet.', greetings: [], starters: [] });
    return;
  }

  const body = req.body ?? {};
  const assistantId = safeAssistantId(body.assistantId);
  const customNames = safeCustomNames(body);
  const assistantName = resolveAssistantDisplayName(assistantId, customNames);
  const addressMeAs = typeof body.addressMeAs === 'string' ? body.addressMeAs.trim().slice(0, 48) : '';
  const localTime = typeof body.localTime === 'string' ? body.localTime.trim().slice(0, 80) : new Date().toISOString();
  const season = typeof body.season === 'string' ? body.season.trim().slice(0, 24) : '';
  const yearPhase = typeof body.yearPhase === 'string' ? body.yearPhase.trim().slice(0, 24) : 'regular';
  const winterEnabled = Boolean(body.winterEnabled);
  const openTasks = Array.isArray(body.openTasks)
    ? body.openTasks.slice(0, 8).map((t: unknown) => String(t).trim().slice(0, 90)).filter(Boolean)
    : [];
  const completedTasksCount = Math.max(0, Math.min(999, Number(body.completedTasksCount) || 0));
  const projects = Array.isArray(body.projects)
    ? body.projects.slice(0, 6).map((p: unknown) => String(p).trim().slice(0, 80)).filter(Boolean)
    : [];
  const recentChats = Array.isArray(body.recentChats)
    ? body.recentChats.slice(0, 8).map((c: unknown) => String(c).trim().slice(0, 70)).filter(Boolean)
    : [];
  const memories = Array.isArray(body.memories)
    ? body.memories.slice(0, 10).map((m: unknown) => String(m).trim().slice(0, 90)).filter(Boolean)
    : [];
  const excludeHeadlines = Array.isArray(body.excludeHeadlines)
    ? body.excludeHeadlines.slice(0, 16).map((h: unknown) => String(h).trim().slice(0, 60)).filter(Boolean)
    : [];

  const ALLOWED_ICONS = [
    'sunrise', 'sun', 'sunset', 'moon', 'sparkles', 'calendar', 'flame',
    'code', 'compass', 'target', 'lightbulb', 'coffee', 'snowflake',
    'trending', 'brain', 'check-square',
  ];

  const systemInstruction = [
    `You craft ultra-concise, living home-screen welcomes and smart quick-action cards for ${assistantName}.`,
    'Analyze the user’s real local date/time, season/year phase, open tasks, projects, recent chats, and saved memories.',
    'Generate:',
    '1. "greetings": EXACTLY 6 varied, natural, warm-but-sharp greeting slides that rotate automatically.',
    '   - "headline": 2 to 5 words MAX (under 34 chars). No exclamation spam, no cringe buzzwords. If user name is empty, NEVER say "there".',
    '   - "subtitle": 1 crisp line (under 74 chars). Adapt across time, weekday/weekend, month, year-end/new-year, open tasks, projects, mood, and fresh ideas.',
    '   - "contextLabel": short pill label (2 to 4 words MAX, under 26 chars, e.g. "Closing 2026", "Active Project", "Midday Focus").',
    '   - "iconKey": one valid icon key from the schema enum.',
    '   - NEVER repeat any headline listed in avoid_headlines.',
    '2. "starters": EXACTLY 8 diverse, ready-to-click quick action buttons (we rotate 4 at a time cleanly).',
    '   - "label": 2 to 3 words MAX (under 20 chars) so the card stays crisp and never overflows the UI.',
    '   - "prompt": concrete, helpful prompt tailored to the user’s real projects, tasks, memories, chats, or timely trends (use /research for live trends/news, /plan for roadmaps, /code for coding, /brainstorm for ideas when helpful).',
    '   - "iconKey": matching icon key from the enum.',
    '   - "badge": optional single word (under 10 chars, e.g. "Project", "Task", "Live", "Idea", "Trend"). Leave empty string on half the cards for calm visual balance.',
    'If projects/tasks/chats are empty, lean on timely seasonal/date goals, fresh ideas, and universal high-value trends — NEVER invent fake project or task names.',
    'Keep everything strictly in crisp English matching the app chrome.',
  ].join('\n');

  const inputPayload = JSON.stringify({
    localTime,
    season,
    yearPhase,
    winterEnabled,
    userName: addressMeAs || null,
    openTasks,
    completedTasksCount,
    projects,
    recentChats,
    memories,
    avoid_headlines: excludeHeadlines,
  });

  try {
    const interaction: any = await createInteractionWithFallback({
      model: 'gemini-helium',
      input: inputPayload,
      system_instruction: systemInstruction,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            greetings: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  headline: { type: 'string' },
                  subtitle: { type: 'string' },
                  contextLabel: { type: 'string' },
                  iconKey: { type: 'string', enum: ALLOWED_ICONS },
                },
                required: ['headline', 'subtitle', 'contextLabel', 'iconKey'],
              },
            },
            starters: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  prompt: { type: 'string' },
                  iconKey: { type: 'string', enum: ALLOWED_ICONS },
                  badge: { type: 'string' },
                },
                required: ['label', 'prompt', 'iconKey'],
              },
            },
          },
          required: ['greetings', 'starters'],
        },
      },
      store: false,
    });

    const rawText = (interaction.output_text || '{}').trim();
    const cleanedJson = rawText.replace(/^```(?:json)?\n?/i, '').replace(/\n?```$/i, '').trim();
    let parsed: { greetings?: unknown[]; starters?: unknown[] } = {};
    try {
      parsed = JSON.parse(cleanedJson) as { greetings?: unknown[]; starters?: unknown[] };
    } catch {
      parsed = { greetings: [], starters: [] };
    }

    res.json({
      greetings: Array.isArray(parsed.greetings) ? parsed.greetings.slice(0, 8) : [],
      starters: Array.isArray(parsed.starters) ? parsed.starters.slice(0, 8) : [],
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.info('[api/workspace/welcome] fallback used:', extractReadableError(err));
    res.status(502).json({ error: extractReadableError(err), greetings: [], starters: [] });
  }
});

// --- Web Push (VAPID) Background Notification Endpoints ---
function getVapidConfig(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || '').trim().replace(/^["']|["']$/g, '');
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim().replace(/^["']|["']$/g, '');
  const subject = (process.env.VAPID_SUBJECT || 'mailto:admin@example.com').trim().replace(/^["']|["']$/g, '');
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject };
}

function isValidPushSubscription(sub: unknown): sub is { endpoint: string; keys: { p256dh: string; auth: string } } {
  if (!sub || typeof sub !== 'object') return false;
  const s = sub as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof s.endpoint !== 'string' || !s.endpoint.startsWith('https://')) return false;
  if (!s.keys || typeof s.keys.p256dh !== 'string' || typeof s.keys.auth !== 'string') return false;
  return s.keys.p256dh.length > 10 && s.keys.auth.length > 4;
}

app.get('/api/push/public-key', (_req, res) => {
  const cfg = getVapidConfig();
  if (!cfg) {
    res.json({ configured: false, publicKey: null });
    return;
  }
  res.json({ configured: true, publicKey: cfg.publicKey });
});

app.post('/api/push/send', async (req, res) => {
  const cfg = getVapidConfig();
  if (!cfg) {
    res.status(503).json({
      error: 'Web Push keys (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY) are not configured on the server.',
    });
    return;
  }

  const body = req.body ?? {};
  if (!isValidPushSubscription(body.subscription)) {
    res.status(400).json({ error: 'A valid HTTPS Web Push subscription is required.' });
    return;
  }

  const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 80) : 'Task Reminder';
  const text = typeof body.body === 'string' ? body.body.trim().slice(0, 220) : '';
  const url = typeof body.url === 'string' && body.url.startsWith('/') ? body.url.slice(0, 120) : '/';
  const convId = typeof body.convId === 'string' ? body.convId.slice(0, 120) : '';
  const taskId = typeof body.taskId === 'string' ? body.taskId.slice(0, 120) : '';
  const repeat = typeof body.repeat === 'string' ? body.repeat.slice(0, 20) : 'none';

  try {
    webPush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
    await webPush.sendNotification(
      body.subscription,
      JSON.stringify({ title, body: text, url, convId, taskId, repeat }),
    );
    res.json({ ok: true });
  } catch (err) {
    const msg = extractReadableError(err);
    console.warn('[api/push/send] error:', msg);
    res.status(502).json({ error: msg });
  }
});

const activeRemindersStore = new Map<
  string,
  {
    subscription: any;
    tasks: Array<{
      taskId: string;
      convId: string;
      text: string;
      dueAt: string;
      repeat?: string;
      notified?: boolean;
    }>;
  }
>();

app.post('/api/push/sync-reminders', (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (!isValidPushSubscription(body.subscription)) {
      res.status(400).json({ error: 'Valid Web Push subscription required.' });
      return;
    }
    const endpoint = body.subscription.endpoint;
    const rawTasks: unknown[] = Array.isArray(body.tasks) ? body.tasks : [];
    const tasks = rawTasks
      .filter(
        (t): t is { taskId: string; convId: string; text: string; dueAt: string; repeat?: string; notified?: boolean } =>
          Boolean(t) &&
          typeof t === 'object' &&
          typeof (t as { taskId?: unknown }).taskId === 'string' &&
          typeof (t as { convId?: unknown }).convId === 'string' &&
          typeof (t as { text?: unknown }).text === 'string' &&
          typeof (t as { dueAt?: unknown }).dueAt === 'string',
      )
      .slice(0, 100);
    activeRemindersStore.set(endpoint, { subscription: body.subscription, tasks });
    res.json({ ok: true, synced: tasks.length });
  } catch (err) {
    console.error('[api/push/sync-reminders] error:', err);
    res.status(200).json({ ok: false, synced: 0, error: extractReadableError(err) });
  }
});

function computeNextRepeatDueAtServer(
  currentDueIso: string,
  repeat: string,
  nowMs: number,
): string | undefined {
  const base = new Date(currentDueIso);
  if (Number.isNaN(base.getTime())) return undefined;
  const next = new Date(base.getTime());
  next.setSeconds(0, 0);

  if (repeat === 'daily') {
    do {
      next.setDate(next.getDate() + 1);
    } while (next.getTime() <= nowMs);
    return next.toISOString();
  }
  if (repeat === 'weekdays') {
    do {
      next.setDate(next.getDate() + 1);
    } while (next.getTime() <= nowMs || next.getDay() === 0 || next.getDay() === 6);
    return next.toISOString();
  }
  if (repeat === 'weekly') {
    do {
      next.setDate(next.getDate() + 7);
    } while (next.getTime() <= nowMs);
    return next.toISOString();
  }
  return undefined;
}

// Background push notification interval for closed tabs / offline reminders
const reminderInterval = setInterval(async () => {
  const cfg = getVapidConfig();
  if (!cfg) return;
  const nowMs = Date.now();
  for (const [endpoint, entry] of activeRemindersStore.entries()) {
    for (const t of entry.tasks) {
      if (!t.dueAt || t.notified) continue;
      const dueMs = new Date(t.dueAt).getTime();
      if (!Number.isNaN(dueMs) && dueMs <= nowMs) {
        t.notified = true;
        try {
          webPush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
          await webPush.sendNotification(
            entry.subscription,
            JSON.stringify({
              title: t.repeat && t.repeat !== 'none' ? `${t.repeat.toUpperCase()} Reminder` : 'Task Reminder',
              body: t.text,
              url: '/',
              convId: t.convId,
              taskId: t.taskId,
              repeat: t.repeat,
            }),
          );

          // If repeating reminder, advance to next due slot automatically
          if (t.repeat && t.repeat !== 'none') {
            const nextSlot = computeNextRepeatDueAtServer(t.dueAt, t.repeat, nowMs);
            if (nextSlot) {
              t.dueAt = nextSlot;
              t.notified = false;
            }
          }
        } catch (err: any) {
          const status = err?.statusCode || err?.status;
          if (status === 404 || status === 410) {
            // Subscription expired or unregistered
            activeRemindersStore.delete(endpoint);
            break;
          }
          console.warn('[background push reminder] failed:', err);
        }
      }
    }
  }
}, 15000);
reminderInterval.unref?.();

// Ensure Express middleware errors return clean JSON instead of opaque 500 HTML
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status =
      typeof (err as { status?: unknown })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    console.error('[api] unhandled middleware error:', err);
    res.status(status).json({ error: extractReadableError(err) });
  },
);

export async function warmupLandingVoicePreview(): Promise<void> {
  if (getApiKeys().length === 0) return;

  await Promise.allSettled(
    VOICE_PREVIEW_TURNS.map(async (turn) => {
      const voice = safeVoiceName(turn.voice, turn.assistantId);
      const cleaned = turn.spokenText.trim();
      const cacheKey = `${turn.assistantId}:${voice}:${cleaned}`;
      if (getCachedTtsAudio(cacheKey) || ttsInFlightSynthesis.has(cacheKey)) {
        return;
      }
      const style = ASSISTANT_PROFILES[turn.assistantId].voiceStyle;
      const promise = (async () => {
        const interaction: any = await createInteractionWithFallback({
          model: lastHealthyTtsModel || 'gemini-3.8-flash-tts',
          apiVersion: 'v1beta',
          input: [
            {
              type: 'text',
              text: cleaned,
              annotations: [{ type: 'speech_metadata', style }],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [{ language: 'en-US', voice }],
          },
          store: false,
        });
        const audioData = interaction.output_audio?.data;
        if (typeof audioData === 'string' && audioData.length > 0) {
          setCachedTtsAudio(cacheKey, audioData, voice);
          return audioData;
        }
        throw new Error('Warmup returned empty audio');
      })().finally(() => {
        ttsInFlightSynthesis.delete(cacheKey);
      });
      ttsInFlightSynthesis.set(cacheKey, promise);
      try {
        await promise;
      } catch {
        // Non-fatal: client falls back gracefully if warmup hits rate limits
      }
    }),
  );
}


