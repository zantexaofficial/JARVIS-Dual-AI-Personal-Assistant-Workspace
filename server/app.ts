import 'dotenv/config';
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import {
  buildAssistantSystemInstruction,
  ASSISTANT_PROFILES,
  resolveAssistantDisplayName,
} from '../src/utils/assistant.ts';
import { isSafeDurableMemory } from '../src/utils/memory.ts';
import type {
  AssistantAccessMode,
  AssistantId,
  IdeAssistAction,
  MemoryItem,
  ResponseStyle,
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
    throw new Error('Server AI credentials are not configured yet. Please configure GEMINI_API_KEY in Vercel environment variables.');
  }

  const keys =
    params.preferFallback && rawKeys.length > 1
      ? [...rawKeys.slice(1), rawKeys[0]]
      : rawKeys;

  const requestedModel = params.model || 'gemini-3.5-flash-lite';
  const isTts = requestedModel.includes('tts');
  const modelCandidates = isTts
    ? Array.from(new Set([requestedModel, 'gemini-3.8-flash-tts']))
    : params.preferFallback
      ? Array.from(new Set(['gemini-3.5-flash-lite', 'gemini-helium', requestedModel]))
      : Array.from(new Set([requestedModel, 'gemini-3.5-flash-lite', 'gemini-helium']));

  let lastError: unknown = null;
  // Fail over across all configured API keys (1 -> 2 -> 3 -> 4 -> 5) on the primary model first
  for (const model of modelCandidates) {
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      try {
        const client = new GoogleGenAI({
          apiKey: key,
          apiVersion: params.apiVersion,
          httpOptions: {
            headers: { 'User-Agent': 'aistudio-build' },
          },
        });
        const { preferFallback: _pf, ...sdkParams } = params;
        const requestPayload: Record<string, unknown> = {
          ...sdkParams,
          model,
        };
        if (model === 'gemini-helium' && !isTts && !params.generation_config) {
          requestPayload.generation_config = { thinking_level: 'minimal' };
        }
        const result = await client.interactions.create(requestPayload as any);
        return result;
      } catch (err) {
        lastError = err;
        console.error(
          `[GeminiMultiKey] API Key #${i + 1} (masked: ${key.slice(0, 6)}...) with model ${model} failed:`,
          extractReadableError(err)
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
          httpOptions: {
            headers: { 'User-Agent': 'aistudio-build' },
          },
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
    .slice(0, 30)
    .map((m, idx) => ({
      id: typeof m.id === 'string' ? m.id : `m_${idx}`,
      content: typeof m.content === 'string' ? m.content.slice(0, 320) : '',
      category: (m.category === 'preference' ||
      m.category === 'project' ||
      m.category === 'workflow' ||
      m.category === 'fact'
        ? m.category
        : 'fact') as MemoryItem['category'],
      sourceAssistant: safeAssistantId(m.sourceAssistant),
      createdAt: typeof m.createdAt === 'string' ? m.createdAt : new Date().toISOString(),
      updatedAt: typeof m.updatedAt === 'string' ? m.updatedAt : new Date().toISOString(),
    }))
    .filter((m) => m.content.trim().length > 0);
}

interface IncomingHistoryMessage {
  role: 'user' | 'assistant';
  assistantId?: AssistantId;
  content: string;
}

function formatConversationInput(
  history: IncomingHistoryMessage[],
  latestMessage: string,
): Array<{ role: 'user' | 'model'; content: string }> {
  const turns: Array<{ role: 'user' | 'model'; content: string }> = [];
  for (const msg of history.slice(-20)) {
    if (!msg || typeof msg.content !== 'string' || !msg.content.trim()) continue;
    if (msg.role === 'user') {
      turns.push({ role: 'user', content: msg.content.slice(0, 8000) });
    } else if (msg.role === 'assistant') {
      const tag = msg.assistantId === 'hania' ? '[HANIA]' : '[JARVIS]';
      turns.push({ role: 'model', content: `${tag} ${msg.content.slice(0, 8000)}` });
    }
  }
  turns.push({ role: 'user', content: latestMessage.slice(0, 12000) });
  return turns;
}

export function extractReadableError(err: unknown): string {
  if (err instanceof Error) {
    const rawMsg = (err.message || 'Unknown error').replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]');
    if (/free tier is not available|billing/i.test(rawMsg)) {
      return 'The Gemini API free tier is unavailable for the current API project. Enable billing or check API keys in Vercel environment settings.';
    }
    if (/API key|API_KEY_INVALID|401|403|PERMISSION_DENIED/i.test(rawMsg)) {
      return 'The Gemini API key is missing, invalid, or lacks permission. Check keys in Vercel environment settings.';
    }
    if (/429|quota|RESOURCE_EXHAUSTED/i.test(rawMsg)) {
      return 'Rate limit or quota reached across configured API keys. Please wait a moment or add additional keys in Vercel.';
    }
    if (/404|NOT_FOUND/i.test(rawMsg)) {
      return 'The requested AI model was not found. Please check deployment settings.';
    }
    return rawMsg.slice(0, 260);
  }
  return 'Unexpected server error while contacting the AI service.';
}

export const app = express();
app.use(express.json({ limit: '8mb' }));

// Health check (exposes no secrets)
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, configured: getApiKeys().length > 0, keyCount: getApiKeys().length });
});

// Streaming dual-assistant chat endpoint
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

  const assistantId = safeAssistantId(body.assistantId);
  const assistantAccess = safeAssistantAccess(body.assistantAccess);
  const customNames = safeCustomNames(body);
  const activeDisplayName = resolveAssistantDisplayName(assistantId, customNames);
  const addressMeAs = typeof body.addressMeAs === 'string' ? body.addressMeAs.slice(0, 40) : '';
  const responseStyle = safeResponseStyle(body.responseStyle);
  const replyLanguage =
    typeof body.replyLanguage === 'string' ? body.replyLanguage.slice(0, 40) : 'Match my language';
  const memories = sanitizeMemories(body.memories);
  const useMemory = body.useMemory !== false;
  const webSearchEnabled = body.webSearchEnabled === true;
  const history = Array.isArray(body.history) ? (body.history as IncomingHistoryMessage[]) : [];

  const systemInstruction = buildAssistantSystemInstruction({
    assistantId,
    addressMeAs,
    responseStyle,
    replyLanguage,
    memories,
    useMemory,
    jarvisName: customNames.jarvisName,
    haniaName: customNames.haniaName,
    assistantAccess,
  });

  const formattedTurns = formatConversationInput(history, message || 'Please inspect the attached image.');
  const textPayload =
    formattedTurns.length === 1
      ? message || 'Please inspect the attached image.'
      : formattedTurns
          .map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${t.content}`)
          .join('\n\n') +
        `\n\nRespond as ${activeDisplayName} (do not prefix with [JARVIS] or [HANIA]).`;

  const inputPayload =
    validImages.length > 0
      ? [
          { type: 'text' as const, text: textPayload },
          ...validImages.map((img) => ({
            type: 'image' as const,
            data: img.data,
            mime_type: img.mimeType as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
          })),
        ]
      : textPayload;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  try {
    res.flushHeaders?.();
  } catch {
    // Ignore on serverless response wrappers that manage header flushing automatically
  }

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  let sentAnyText = false;

  try {
    const stream = await createInteractionWithFallback({
      model: 'gemini-3.5-flash-lite',
      input: inputPayload,
      system_instruction: systemInstruction,
      ...(webSearchEnabled ? { tools: [{ type: 'google_search' }] } : {}),
      stream: true,
      store: false,
      preferFallback: body.preferFallback === true,
    });

    for await (const event of stream as any) {
      if (clientClosed) break;
      if (
        event.event_type === 'step.delta' &&
        event.delta &&
        'type' in event.delta &&
        event.delta.type === 'text' &&
        typeof event.delta.text === 'string' &&
        event.delta.text.length > 0
      ) {
        sentAnyText = true;
        res.write(`data: ${JSON.stringify({ type: 'delta', text: event.delta.text })}\n\n`);
      } else if (event.event_type === 'error') {
        const errText = extractReadableError(
          new Error(
            'error' in event && event.error && typeof event.error === 'object' && 'message' in event.error
              ? String((event.error as { message?: unknown }).message)
              : 'AI stream returned an error.',
          ),
        );
        console.error('[api/chat] stream error:', errText);
        if (!clientClosed) {
          res.write(`data: ${JSON.stringify({ type: 'error', error: errText })}\n\n`);
          res.end();
        }
        return;
      }
    }

    if (!clientClosed) {
      if (!sentAnyText) {
        res.write(
          `data: ${JSON.stringify({ type: 'error', error: 'No response was returned by the AI service. Please try again.' })}\n\n`,
        );
      } else {
        res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
      }
      res.end();
    }
  } catch (err) {
    const errorText = extractReadableError(err);
    console.error('[api/chat] error:', err);
    if (!clientClosed) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: errorText })}\n\n`);
      res.end();
    }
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
      model: 'gemini-3.5-flash-lite',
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

  try {
    const interaction: any = await createInteractionWithFallback({
      model: 'gemini-3.8-flash-lite-tts',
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

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'No audio returned from speech synthesizer.' });
      return;
    }

    res.json({ audioBase64: audio.data, mimeType: 'audio/wav', voice });
  } catch (err) {
    const errorText = extractReadableError(err);
    console.error('[api/tts] error:', err);
    res.status(502).json({ error: errorText });
  }
});

// Automatic AI task & selective long-term memory extraction across conversations
app.post('/api/workspace/analyze', async (req, res) => {
  if (getApiKeys().length === 0) {
    res.status(503).json({ error: 'Server AI credentials are not configured yet.', tasks: [], memories: [] });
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
  const existingMemories = Array.isArray(body.existingMemories)
    ? body.existingMemories.filter((m: unknown): m is string => typeof m === 'string').slice(0, 40)
    : [];

  if (!transcript && !userMessage && !assistantReply) {
    res.status(400).json({ error: 'Conversation text is required.', tasks: [], memories: [] });
    return;
  }

  const systemInstruction = [
    `You are the strict durable memory and task analyzer for ${activeDisplayName}.`,
    'Inspect the conversation turn and return strict JSON with three arrays: "tasks", "memories", and "forgetTargets".',
    captureTasks
      ? 'TASKS RULES: Extract ONLY concrete, actionable follow-up tasks or deliverables discussed or committed to in this conversation (max 3). Skip vague ideas or items already in Existing Tasks. Keep each task under 95 characters starting with a verb.'
      : 'TASKS RULES: Return an empty "tasks" array.',
    captureMemory
      ? [
          'DURABLE MEMORY RULES (STRICT — FOLLOW EVERY RULE):',
          '- Save ONLY facts the user explicitly stated that remain true tomorrow (name, work/profession, skills, likes/interests, active project, goals, preferences) (max 2).',
          '- ZERO INFERENCE: Never assume or deduce unstated labels. If the user says "mujhe React pasand hai", save "User likes React" or "User React ko pasand karta hai" — NEVER "User is a frontend developer".',
          '- NO TEMPORARY STATE: Never save today\'s mood, tomorrow\'s meeting, one-off questions, greetings, or small talk.',
          '- SENSITIVE TOPICS: Save health, religion, political opinions, or income ONLY if explicitly stated by the user AND genuinely needed for ongoing assistance.',
          '- NEVER SAVE SECRETS/PII: Never save passwords, passcodes, PINs, credit/debit card numbers, CVVs, CNIC/national ID numbers, or bank account/IBAN numbers.',
          '- Skip anything already covered by Existing Memories. Return [] when nothing durable was explicitly shared.',
          '- FORGET REQUESTS: If the user says "ye bhool jao", "forget ...", or asks to delete a remembered fact, put short topic keywords or exact memory phrases to remove into "forgetTargets" (max 3); otherwise return [].',
        ].join('\n')
      : 'DURABLE MEMORY RULES: Return empty "memories" and "forgetTargets" arrays.',
  ].join('\n');

  const inputPayload = [
    transcript ? `Conversation transcript:\n${transcript}` : `User message:\n${userMessage}\n\nAssistant reply:\n${assistantReply}`,
    existingTasks.length > 0 ? `Existing Tasks:\n- ${existingTasks.join('\n- ')}` : '',
    existingMemories.length > 0 ? `Existing Memories:\n- ${existingMemories.join('\n- ')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const interaction: any = await createInteractionWithFallback({
      model: 'gemini-3.5-flash-lite',
      input: inputPayload,
      system_instruction: systemInstruction,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            tasks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  text: { type: 'string' },
                  meta: { type: 'string' },
                },
                required: ['text'],
              },
            },
            memories: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  content: { type: 'string' },
                  category: {
                    type: 'string',
                    enum: ['preference', 'project', 'fact', 'workflow'],
                  },
                },
                required: ['content', 'category'],
              },
            },
            forgetTargets: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: ['tasks', 'memories', 'forgetTargets'],
        },
      },
      store: false,
    });

    const rawText = (interaction.output_text || '{}').trim();
    const cleanedJson = rawText.replace(/^```(?:json)?\n?/i, '').replace(/\n?```$/i, '').trim();
    let parsed: { tasks?: unknown[]; memories?: unknown[]; forgetTargets?: unknown[] } = {};
    try {
      parsed = JSON.parse(cleanedJson) as {
        tasks?: unknown[];
        memories?: unknown[];
        forgetTargets?: unknown[];
      };
    } catch {
      parsed = { tasks: [], memories: [], forgetTargets: [] };
    }

    const tasks = captureTasks && Array.isArray(parsed.tasks)
      ? parsed.tasks
          .filter((item): item is { text: string; meta?: string } => Boolean(item) && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string')
          .slice(0, 3)
          .map((t) => ({
            text: t.text.trim().slice(0, 120),
            meta: typeof t.meta === 'string' && t.meta.trim() ? t.meta.trim().slice(0, 40) : undefined,
          }))
          .filter((t) => t.text.length >= 4)
      : [];

    const validCategories = new Set(['preference', 'project', 'fact', 'workflow']);
    const memories = captureMemory && Array.isArray(parsed.memories)
      ? parsed.memories
          .filter(
            (item): item is { content: string; category?: string } =>
              Boolean(item) &&
              typeof item === 'object' &&
              typeof (item as { content?: unknown }).content === 'string',
          )
          .slice(0, 2)
          .map((m) => ({
            content: m.content.trim().slice(0, 200),
            category: (m.category && validCategories.has(m.category)
              ? m.category
              : 'fact') as MemoryItem['category'],
          }))
          .filter((m) => m.content.length >= 8 && isSafeDurableMemory(m.content))
      : [];

    const forgetTargets = Array.isArray(parsed.forgetTargets)
      ? parsed.forgetTargets
          .filter((item): item is string => typeof item === 'string' && item.trim().length >= 2)
          .slice(0, 3)
          .map((t) => t.trim().slice(0, 80))
      : [];

    res.json({ tasks, memories, forgetTargets });
  } catch (err) {
    const errorText = extractReadableError(err);
    console.error('[api/workspace/analyze] error:', err);
    res.status(502).json({ error: errorText, tasks: [], memories: [], forgetTargets: [] });
  }
});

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

