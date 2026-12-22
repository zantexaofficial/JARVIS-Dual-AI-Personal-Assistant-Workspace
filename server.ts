import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import { buildAssistantSystemInstruction, ASSISTANT_PROFILES } from './src/utils/assistant.ts';
import type { AssistantId, IdeAssistAction, MemoryItem, ResponseStyle } from './src/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Module-scope Gemini clients (API key stays strictly server-side)
const apiKey = process.env.GEMINI_API_KEY || '';
const ai = new GoogleGenAI({
  apiKey,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const liveAi = new GoogleGenAI({
  apiKey,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const audioAi = new GoogleGenAI({
  apiKey,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const ALLOWED_VOICES = new Set([
  'Charon', 'Puck', 'Fenrir', 'Orus', 'Enceladus',
  'Kore', 'Zephyr', 'Aoede', 'Leda', 'Fola',
]);

function safeAssistantId(raw: unknown): AssistantId {
  return raw === 'hania' ? 'hania' : 'jarvis';
}

function safeResponseStyle(raw: unknown): ResponseStyle {
  if (raw === 'detailed' || raw === 'friendly' || raw === 'direct') return raw;
  return 'direct';
}

function safeVoiceName(raw: unknown, assistantId: AssistantId): string {
  if (typeof raw === 'string' && ALLOWED_VOICES.has(raw)) return raw;
  return ASSISTANT_PROFILES[assistantId].defaultVoice;
}

function sanitizeMemories(raw: unknown): MemoryItem[] {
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

function extractReadableError(err: unknown): string {
  if (err instanceof Error) {
    const rawMsg = (err.message || 'Unknown error').replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]');
    if (/free tier is not available|billing/i.test(rawMsg)) {
      return 'The Gemini API free tier is unavailable for the current API project. Enable billing or select another API key in Settings > Secrets.';
    }
    if (/API key|API_KEY_INVALID|401|403|PERMISSION_DENIED/i.test(rawMsg)) {
      return 'The Gemini API key is missing, invalid, or lacks permission. Check it in Settings > Secrets.';
    }
    if (/429|quota|RESOURCE_EXHAUSTED/i.test(rawMsg)) {
      return 'Rate limit or quota reached. Please wait a moment or check billing in Settings > Secrets.';
    }
    if (/404|NOT_FOUND/i.test(rawMsg)) {
      return 'The requested AI model or endpoint was not found. Please check server configuration.';
    }
    return rawMsg.slice(0, 260);
  }
  return 'Unexpected server error while contacting the AI service.';
}

const app = express();
app.use(express.json({ limit: '8mb' }));

// Health check (exposes no secrets)
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, configured: Boolean(apiKey) });
});

// Streaming dual-assistant chat endpoint
app.post('/api/chat', async (req, res) => {
  if (!apiKey) {
    res.status(503).json({ error: 'Server AI credentials are not configured yet.' });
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
  const addressMeAs = typeof body.addressMeAs === 'string' ? body.addressMeAs.slice(0, 40) : 'Boss';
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
  });

  // Build plain prompt transcript with shared history for stateless replay compatibility
  const formattedTurns = formatConversationInput(history, message || 'Please inspect the attached image.');
  const textPayload =
    formattedTurns.length === 1
      ? message || 'Please inspect the attached image.'
      : formattedTurns
          .map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${t.content}`)
          .join('\n\n') + '\n\nRespond as ' + ASSISTANT_PROFILES[assistantId].name + ' (do not prefix with [JARVIS] or [HANIA]).';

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
  res.flushHeaders?.();

  let clientClosed = false;
  // In Express 4 / Node 18+, req.on('close') fires as soon as the POST body finishes reading.
  // Listen on res.on('close') and check !res.writableEnded to detect true client disconnects.
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  let sentAnyText = false;

  try {
    const stream = await ai.interactions.create({
      model: 'gemini-helium',
      input: inputPayload,
      system_instruction: systemInstruction,
      ...(webSearchEnabled ? { tools: [{ type: 'google_search' }] } : {}),
      stream: true,
      store: false,
    });

    for await (const event of stream) {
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
    console.error('[api/chat]', errorText);
    if (!clientClosed) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: errorText })}\n\n`);
      res.end();
    }
  }
});

// Project IDE coding assistant endpoint
app.post('/api/ide/assist', async (req, res) => {
  if (!apiKey) {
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
      addressMeAs: typeof body.addressMeAs === 'string' ? body.addressMeAs.slice(0, 40) : 'Boss',
      responseStyle: 'direct',
      replyLanguage: 'Match my language',
      memories,
      useMemory: body.useMemory !== false,
    }),
    `You are operating inside the JARVIS Project IDE for project "${projectName}".`,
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
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: userTask,
      system_instruction: systemInstruction,
      store: false,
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
    console.error('[api/ide/assist]', errorText);
    res.status(502).json({ error: errorText });
  }
});

// Gemini TTS endpoint (unary WAV audio for distinct male/female voices)
app.post('/api/tts', async (req, res) => {
  if (!apiKey) {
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
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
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
    console.error('[api/tts]', errorText);
    res.status(502).json({ error: errorText });
  }
});

// Automatic AI task & selective long-term memory extraction across conversations
app.post('/api/workspace/analyze', async (req, res) => {
  if (!apiKey) {
    res.status(503).json({ error: 'Server AI credentials are not configured yet.', tasks: [], memories: [] });
    return;
  }

  const body = req.body ?? {};
  const userMessage = typeof body.userMessage === 'string' ? body.userMessage.trim().slice(0, 6000) : '';
  const assistantReply = typeof body.assistantReply === 'string' ? body.assistantReply.trim().slice(0, 6000) : '';
  const transcript = typeof body.transcript === 'string' ? body.transcript.trim().slice(0, 10000) : '';
  const assistantId = safeAssistantId(body.assistantId);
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
    `You are the workspace intelligence analyzer for ${ASSISTANT_PROFILES[assistantId].name}.`,
    'Inspect the conversation turn and return strict JSON with two arrays: "tasks" and "memories".',
    captureTasks
      ? 'TASKS RULES: Extract ONLY concrete, actionable follow-up tasks or deliverables discussed or committed to in this conversation (max 3). Skip vague ideas or items already in Existing Tasks. Keep each task under 95 characters starting with a verb.'
      : 'TASKS RULES: Return an empty "tasks" array.',
    captureMemory
      ? 'MEMORIES RULES: Extract ONLY genuinely useful, durable long-term facts, user preferences, active project details, or recurring workflows that will help in future conversations (max 2). DO NOT save greetings, small talk, temporary questions, generic trivia, or anything already covered by Existing Memories. When nothing durable was shared, return an empty array.'
      : 'MEMORIES RULES: Return an empty "memories" array.',
  ].join('\n');

  const inputPayload = [
    transcript ? `Conversation transcript:\n${transcript}` : `User message:\n${userMessage}\n\nAssistant reply:\n${assistantReply}`,
    existingTasks.length > 0 ? `Existing Tasks:\n- ${existingTasks.join('\n- ')}` : '',
    existingMemories.length > 0 ? `Existing Memories:\n- ${existingMemories.join('\n- ')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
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
          },
          required: ['tasks', 'memories'],
        },
      },
      store: false,
    });

    const rawText = (interaction.output_text || '{}').trim();
    const cleanedJson = rawText.replace(/^```(?:json)?\n?/i, '').replace(/\n?```$/i, '').trim();
    let parsed: { tasks?: unknown[]; memories?: unknown[] } = {};
    try {
      parsed = JSON.parse(cleanedJson) as { tasks?: unknown[]; memories?: unknown[] };
    } catch {
      parsed = { tasks: [], memories: [] };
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
          .filter((m) => m.content.length >= 8)
      : [];

    res.json({ tasks, memories });
  } catch (err) {
    const errorText = extractReadableError(err);
    console.error('[api/workspace/analyze]', errorText);
    res.status(502).json({ error: errorText, tasks: [], memories: [] });
  }
});

const server = http.createServer(app);

// WebSocket bridge for real-time Gemini Live Voice (/api/live)
const wss = new WebSocketServer({ server, path: '/api/live' });

wss.on('connection', (clientWs: WebSocket) => {
  let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
  let closed = false;

  const safeSend = (payload: Record<string, unknown>) => {
    if (!closed && clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  const cleanup = () => {
    closed = true;
    try {
      session?.close();
    } catch {
      // Ignore close errors
    }
    session = null;
  };

  clientWs.on('close', cleanup);
  clientWs.on('error', cleanup);

  clientWs.on('message', async (raw) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw.toString()) as Record<string, unknown>;
    } catch {
      return;
    }

    if (msg.type === 'start') {
      if (!apiKey) {
        safeSend({ type: 'error', error: 'Server AI credentials are not configured yet.' });
        return;
      }
      if (session) return;

      const assistantId = safeAssistantId(msg.assistantId);
      const voiceName = safeVoiceName(msg.voice, assistantId);
      const addressMeAs =
        typeof msg.addressMeAs === 'string' ? msg.addressMeAs.slice(0, 40) : 'Boss';
      const memories = sanitizeMemories(msg.memories);
      const useMemory = msg.useMemory !== false;
      const historySummary =
        typeof msg.historySummary === 'string' ? msg.historySummary.slice(0, 3000) : '';

      const baseInstruction = buildAssistantSystemInstruction({
        assistantId,
        addressMeAs,
        responseStyle: 'friendly',
        replyLanguage:
          typeof msg.replyLanguage === 'string' ? msg.replyLanguage.slice(0, 40) : 'Match my language',
        memories,
        useMemory,
        liveVoice: true,
      });

      const systemInstruction = historySummary
        ? `${baseInstruction}\n\nRecent shared conversation context:\n${historySummary}`
        : baseInstruction;

      try {
        session = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
            systemInstruction,
          },
          callbacks: {
            onopen: () => {
              safeSend({ type: 'connected', assistantId, voice: voiceName });
            },
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                safeSend({ type: 'inputTranscript', text: content.inputTranscription.text });
              }
              if (content?.outputTranscription?.text) {
                safeSend({ type: 'outputTranscript', text: content.outputTranscription.text });
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  safeSend({ type: 'audio', audio: part.inlineData.data });
                }
              }
              if (content?.interrupted) {
                safeSend({ type: 'interrupted' });
              }
              if (content?.turnComplete) {
                safeSend({ type: 'turnComplete' });
              }
            },
            onerror: (err: unknown) => {
              safeSend({ type: 'error', error: extractReadableError(err) });
            },
            onclose: () => {
              safeSend({ type: 'closed' });
            },
          },
        });
      } catch (err) {
        safeSend({ type: 'error', error: extractReadableError(err) });
      }
      return;
    }

    if (!session) return;

    if (msg.type === 'audio' && typeof msg.audio === 'string') {
      try {
        session.sendRealtimeInput({
          audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
        });
      } catch {
        // Ignore transient send failures on closing socket
      }
      return;
    }

    if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
      try {
        session.sendRealtimeInput({ text: msg.text.trim().slice(0, 4000) });
      } catch {
        safeSend({ type: 'error', error: 'Unable to send message to live voice session.' });
      }
      return;
    }

    if (msg.type === 'stop') {
      cleanup();
      safeSend({ type: 'closed' });
    }
  });
});

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/')) {
          next();
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`JARVIS server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start JARVIS server:', err);
  process.exit(1);
});
