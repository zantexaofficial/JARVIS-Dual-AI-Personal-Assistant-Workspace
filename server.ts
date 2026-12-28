import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import type { LiveServerMessage } from '@google/genai';
import { Modality } from '@google/genai';
import { buildAssistantSystemInstruction } from './src/utils/assistant.ts';
import {
  app,
  extractReadableError,
  connectLiveWithFallback,
  apiKey,
  safeAssistantAccess,
  safeAssistantId,
  safeCustomNames,
  safeVoiceName,
  sanitizeMemories,
  warmupLandingVoicePreview,
} from './server/app.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const server = http.createServer(app);

// WebSocket bridge for real-time Gemini Live Voice (/api/live)
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const pathname = new URL(req.url || '/', 'http://localhost').pathname;
  if (pathname === '/api/live') {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
    return;
  }
  if (IS_PROD || process.env.DISABLE_HMR === 'true' || pathname !== '/__vite_hmr') {
    socket.destroy();
  }
});

wss.on('connection', (clientWs: WebSocket) => {
  let session: Awaited<ReturnType<typeof connectLiveWithFallback>> | null = null;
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
      const assistantAccess = safeAssistantAccess(msg.assistantAccess);
      const customNames = safeCustomNames(msg);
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
        jarvisName: customNames.jarvisName,
        haniaName: customNames.haniaName,
        assistantAccess,
      });

      const systemInstruction = historySummary
        ? `${baseInstruction}\n\nRecent shared conversation context:\n${historySummary}`
        : baseInstruction;

      try {
        session = await connectLiveWithFallback({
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

    if (msg.type === 'video' && typeof msg.data === 'string' && msg.data.length > 0) {
      const mimeType =
        typeof msg.mimeType === 'string' && msg.mimeType.startsWith('image/')
          ? msg.mimeType
          : 'image/jpeg';
      try {
        session.sendRealtimeInput({
          video: { data: msg.data, mimeType },
        });
      } catch {
        // Ignore transient video frame send failures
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
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: disableHmr
          ? false
          : {
              server,
              path: '/__vite_hmr',
            },
      },
      appType: 'spa',
    });
    if (disableHmr) {
      // If a browser executes a cached dev-mode PWA entry script, return a clean no-op
      // instead of calling import.meta.hot.send('vite-pwa-plugin:dev-ready').
      app.get('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send('export default function registerDevSW() {}\n');
      });
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result?.code) {
            next();
            return;
          }
          // In Vite 8 middlewareMode with ws:false, @vite/client still tries to open
          // a WebSocket to port 24678, throwing "WebSocket closed without opened."
          // Turn send() before connect into a no-op so HMR plugins never throw.
          const patched = result.code
            .replace(
              'transport.connect(createHMRHandler(handleMessage));',
              '/* HMR WebSocket disabled via DISABLE_HMR=true */',
            )
            .replace(
              'else throw new SendBeforeConnectError("send was called before connect");',
              'else return;',
            )
            .replace(
              'ws.send(JSON.stringify(data));',
              'ws?.send(JSON.stringify(data));',
            );
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.send(patched);
        } catch (err) {
          next(err);
        }
      });
    }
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
    setTimeout(() => {
      void warmupLandingVoicePreview();
    }, 1500);
  });
}

startServer().catch((err) => {
  console.error('Failed to start JARVIS server:', err);
  process.exit(1);
});
