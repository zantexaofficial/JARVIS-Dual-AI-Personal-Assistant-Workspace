import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppSettings, AssistantId, ChatAttachment, ChatMessage, MemoryItem } from '../types.ts';
import { getVoiceForAssistant } from './assistant.ts';
import { apiUrl, getApiBaseUrl } from './appRelease.ts';
import { playAppSound, unlockAppAudio } from './sounds.ts';
import {
  base64PcmToFloat32,
  base64ToArrayBuffer,
  floatTo16BitPcmBase64,
  formatConversationLiveHistory,
  prepareLiveTurnInput,
  resolveLiveProxyWsUrl,
} from './liveVoice.ts';
import type { HologramState } from './hologram.ts';

export type LiveConnState = 'idle' | 'connecting' | 'live' | 'error';
export type LiveOrbMode = 'listening' | 'thinking' | 'speaking';
export type LiveSessionKind = 'gemini-live' | 'proxy-ws' | 'handsfree-turn';

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results?: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface UseLiveVoiceSessionOptions {
  activeAssistant: AssistantId;
  memories: MemoryItem[];
  sharedMessages: ChatMessage[];
  settings: AppSettings;
  onAppendMessage: (
    role: 'user' | 'assistant',
    text: string,
    via: 'voice' | 'typed',
    attachments?: ChatAttachment[],
  ) => void;
  onAssistantDelta?: (text: string) => void;
}

export function useLiveVoiceSession({
  activeAssistant,
  memories,
  sharedMessages,
  settings,
  onAppendMessage,
  onAssistantDelta,
}: UseLiveVoiceSessionOptions) {
  const [conn, setConn] = useState<LiveConnState>('idle');
  const [mode, setMode] = useState<LiveOrbMode>('listening');
  const [sessionKind, setSessionKind] = useState<LiveSessionKind>('gemini-live');
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [holoPulseNonce, setHoloPulseNonce] = useState(0);
  const [interimTranscript, setInterimTranscript] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const wsModeRef = useRef<'direct' | 'proxy'>('direct');
  const wsReadyForAudioRef = useRef(false);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<AudioNode | null>(null);
  const workletUrlRef = useRef<string | null>(null);
  const activeSourcesRef = useRef<Set<AudioScheduledSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const turnAbortRef = useRef<AbortController | null>(null);
  const handsfreeLoopRef = useRef(false);
  const latestVisionImagesRef = useRef<Array<{ data: string; mimeType: string; capturedAt: number }>>([]);
  const visionActiveRef = useRef(false);
  const latestBarcodeNoteRef = useRef<string>('');

  const mutedRef = useRef(muted);
  const speakerRef = useRef(speakerOn);
  const volumeRef = useRef(settings.voice.volume);
  const speedRef = useRef(settings.voice.speechSpeed);
  const assistantRef = useRef(activeAssistant);
  const connRef = useRef(conn);
  const modeRef = useRef(mode);
  const settingsRef = useRef(settings);
  const memoriesRef = useRef(memories);
  const sharedMessagesRef = useRef(sharedMessages);
  const previewTimerRef = useRef<number | null>(null);
  const restartRecTimerRef = useRef<number | null>(null);
  const onAppendRef = useRef(onAppendMessage);
  const onDeltaRef = useRef(onAssistantDelta);

  mutedRef.current = muted;
  speakerRef.current = speakerOn;
  volumeRef.current = settings.voice.volume;
  speedRef.current = settings.voice.speechSpeed;
  assistantRef.current = activeAssistant;
  connRef.current = conn;
  modeRef.current = mode;
  settingsRef.current = settings;
  memoriesRef.current = memories;
  sharedMessagesRef.current = sharedMessages;
  onAppendRef.current = onAppendMessage;
  onDeltaRef.current = onAssistantDelta;

  const isHania = activeAssistant === 'hania';

  // Keep latest image attachments from shared chat history synchronized for seamless voice follow-ups
  useEffect(() => {
    for (let i = sharedMessages.length - 1; i >= 0; i -= 1) {
      const m = sharedMessages[i];
      const imgAtts = (m.attachments ?? []).filter(
        (a) => a.kind === 'image' && typeof a.dataUrl === 'string' && a.dataUrl.includes(','),
      );
      if (imgAtts.length > 0) {
        const extracted = imgAtts
          .slice(0, 2)
          .map((a) => {
            const url = a.dataUrl || '';
            const idx = url.indexOf(',');
            const raw = idx >= 0 ? url.slice(idx + 1) : '';
            return {
              data: raw,
              mimeType: a.mimeType || 'image/jpeg',
              capturedAt: Date.now(),
            };
          })
          .filter((x) => x.data.length > 0);
        if (extracted.length > 0) {
          latestVisionImagesRef.current = extracted;
        }
        break;
      }
    }
  }, [sharedMessages]);

  const sendRealtimeVideoPayload = useCallback((base64Data: string, mimeType = 'image/jpeg') => {
    if (!base64Data || wsRef.current?.readyState !== WebSocket.OPEN) return false;
    try {
      if (wsModeRef.current === 'direct') {
        wsRef.current.send(
          JSON.stringify({
            realtimeInput: {
              video: { mimeType, data: base64Data },
            },
          }),
        );
      } else {
        wsRef.current.send(
          JSON.stringify({
            type: 'video',
            mimeType,
            data: base64Data,
          }),
        );
      }
      return true;
    } catch {
      return false;
    }
  }, []);

  const sendVideoFrame = useCallback(
    (base64Data: string, mimeType = 'image/jpeg') => {
      if (!base64Data) return;
      latestVisionImagesRef.current = [
        { data: base64Data, mimeType, capturedAt: Date.now() },
      ];
      if (connRef.current === 'live') {
        sendRealtimeVideoPayload(base64Data, mimeType);
      }
    },
    [sendRealtimeVideoPayload],
  );

  const setVisionActive = useCallback((active: boolean) => {
    visionActiveRef.current = active;
    if (!active) {
      latestBarcodeNoteRef.current = '';
    }
  }, []);

  const syncBarcodeContext = useCallback((note: string | null) => {
    latestBarcodeNoteRef.current = (note || '').trim();
  }, []);

  const ensureOutputAudioReady = useCallback(() => {
    unlockAppAudio();
    let outCtx = outputCtxRef.current;
    if (!outCtx || outCtx.state === 'closed') {
      outCtx = new AudioContext({ sampleRate: 24000 });
      outputCtxRef.current = outCtx;
      nextStartTimeRef.current = outCtx.currentTime;
      outputAnalyserRef.current = null;
    }
    if (outCtx.state === 'suspended') {
      outCtx.resume().catch(() => {});
    }
    if (!outputAnalyserRef.current) {
      const outAnalyser = outCtx.createAnalyser();
      outAnalyser.fftSize = 512;
      outAnalyser.smoothingTimeConstant = 0.72;
      outAnalyser.connect(outCtx.destination);
      outputAnalyserRef.current = outAnalyser;
    }
    return { outCtx, outAnalyser: outputAnalyserRef.current };
  }, []);

  const stopAudioPlayback = useCallback(() => {
    if (previewTimerRef.current) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    setPreviewPlaying(false);
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore stopped sources
      }
    }
    activeSourcesRef.current.clear();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore speech synthesis errors
      }
    }
    if (outputCtxRef.current && outputCtxRef.current.state !== 'closed') {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    }
  }, []);

  const stopHandsFreeRecognition = useCallback(() => {
    handsfreeLoopRef.current = false;
    if (restartRecTimerRef.current) {
      window.clearTimeout(restartRecTimerRef.current);
      restartRecTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore stop failures
      }
      recognitionRef.current = null;
    }
    setInterimTranscript('');
  }, []);

  const cleanupSession = useCallback(() => {
    wsReadyForAudioRef.current = false;
    stopHandsFreeRecognition();
    turnAbortRef.current?.abort();
    turnAbortRef.current = null;
    stopAudioPlayback();

    try {
      processorRef.current?.disconnect();
    } catch {
      // ignore
    }
    processorRef.current = null;
    if (workletUrlRef.current) {
      URL.revokeObjectURL(workletUrlRef.current);
      workletUrlRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    inputAnalyserRef.current = null;
    outputAnalyserRef.current = null;

    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws.readyState === WebSocket.OPEN && wsModeRef.current === 'proxy') {
        try {
          ws.send(JSON.stringify({ type: 'stop' }));
        } catch {
          // ignore
        }
      }
      ws.close();
    }
    setMicLevel(0);
  }, [stopAudioPlayback, stopHandsFreeRecognition]);

  useEffect(() => cleanupSession, [cleanupSession]);

  const scheduleTurnRestartRef = useRef<() => void>(() => undefined);

  const playAudioBuffer = useCallback((buffer: AudioBuffer) => {
    if (!speakerRef.current) return;
    const { outCtx, outAnalyser } = ensureOutputAudioReady();
    const src = outCtx.createBufferSource();
    src.buffer = buffer;

    const gain = outCtx.createGain();
    gain.gain.value = Math.max(0.05, volumeRef.current);
    src.connect(gain);
    gain.connect(outAnalyser);

    const startAt = Math.max(outCtx.currentTime, nextStartTimeRef.current);
    src.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;
    activeSourcesRef.current.add(src);
    setMode('speaking');

    src.onended = () => {
      activeSourcesRef.current.delete(src);
      if (activeSourcesRef.current.size === 0) {
        setPreviewPlaying(false);
        setMode('listening');
        if (handsfreeLoopRef.current && !mutedRef.current) {
          scheduleTurnRestartRef.current();
        }
      }
    };
  }, [ensureOutputAudioReady]);

  const schedulePcmChunk = useCallback((base64: string) => {
    if (!speakerRef.current) return;
    const { outCtx } = ensureOutputAudioReady();
    const floatData = base64PcmToFloat32(base64);
    const buffer = outCtx.createBuffer(1, floatData.length, 24000);
    buffer.getChannelData(0).set(floatData);
    playAudioBuffer(buffer);
  }, [ensureOutputAudioReady, playAudioBuffer]);

  const playEncodedTtsAudio = useCallback(async (base64Audio: string) => {
    if (!speakerRef.current) return false;
    try {
      const { outCtx } = ensureOutputAudioReady();
      const decoded = await outCtx.decodeAudioData(base64ToArrayBuffer(base64Audio));
      playAudioBuffer(decoded);
      return true;
    } catch {
      return false;
    }
  }, [ensureOutputAudioReady, playAudioBuffer]);

  const togglePreviewVoice = useCallback(() => {
    if (previewPlaying) {
      stopAudioPlayback();
      setMode('listening');
      return;
    }

    const { outCtx, outAnalyser } = ensureOutputAudioReady();
    stopAudioPlayback();
    setErrorMsg(null);
    setPreviewPlaying(true);
    setMode('speaking');
    setHoloPulseNonce((n) => n + 1);

    const now = outCtx.currentTime;
    const duration = 1.8;
    const masterGain = outCtx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.exponentialRampToValueAtTime(Math.max(0.08, volumeRef.current * 0.24), now + 0.14);
    masterGain.gain.setValueAtTime(Math.max(0.08, volumeRef.current * 0.24), now + 0.55);
    masterGain.gain.exponentialRampToValueAtTime(Math.max(0.04, volumeRef.current * 0.14), now + 0.78);
    masterGain.gain.exponentialRampToValueAtTime(Math.max(0.08, volumeRef.current * 0.26), now + 1.05);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const formantFilter = outCtx.createBiquadFilter();
    formantFilter.type = 'bandpass';
    formantFilter.Q.value = 2.4;
    formantFilter.frequency.setValueAtTime(isHania ? 620 : 440, now);
    formantFilter.frequency.exponentialRampToValueAtTime(isHania ? 1180 : 860, now + 0.6);
    formantFilter.frequency.exponentialRampToValueAtTime(isHania ? 780 : 540, now + 1.2);
    formantFilter.frequency.exponentialRampToValueAtTime(isHania ? 1040 : 720, now + duration);

    formantFilter.connect(masterGain);
    masterGain.connect(outAnalyser);

    const freqs = isHania ? [220, 330, 554.37] : [130.81, 196, 329.63];
    freqs.forEach((f, idx) => {
      const osc = outCtx.createOscillator();
      osc.type = idx === 0 ? 'sawtooth' : idx === 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 1.12, now + 0.55);
      osc.frequency.exponentialRampToValueAtTime(f * 0.96, now + 1.15);
      osc.frequency.exponentialRampToValueAtTime(f * 1.05, now + duration);
      osc.connect(formantFilter);
      activeSourcesRef.current.add(osc);
      osc.onended = () => {
        activeSourcesRef.current.delete(osc);
      };
      osc.start(now);
      osc.stop(now + duration);
    });

    previewTimerRef.current = window.setTimeout(() => {
      setPreviewPlaying(false);
      if (activeSourcesRef.current.size === 0) {
        setMode('listening');
      }
    }, duration * 1000 + 60);
  }, [ensureOutputAudioReady, isHania, previewPlaying, stopAudioPlayback]);

  const sendAudioChunk = useCallback((channel: Float32Array) => {
    let sum = 0;
    for (let i = 0; i < channel.length; i++) sum += channel[i] * channel[i];
    const rms = Math.sqrt(sum / channel.length);
    setMicLevel(mutedRef.current ? 0 : Math.min(1, rms * 5.2));

    if (
      !mutedRef.current &&
      wsReadyForAudioRef.current &&
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      const data = floatTo16BitPcmBase64(channel);
      if (wsModeRef.current === 'direct') {
        wsRef.current.send(
          JSON.stringify({
            realtimeInput: {
              audio: { mimeType: 'audio/pcm;rate=16000', data },
            },
          }),
        );
      } else {
        wsRef.current.send(JSON.stringify({ type: 'audio', audio: data }));
      }
    }
  }, []);

  const attachMicAnalyser = useCallback(async (stream: MediaStream) => {
    const inCtx = new AudioContext({ sampleRate: 16000 });
    inputCtxRef.current = inCtx;
    if (inCtx.state === 'suspended') {
      inCtx.resume().catch(() => {});
    }

    const source = inCtx.createMediaStreamSource(stream);
    const inAnalyser = inCtx.createAnalyser();
    inAnalyser.fftSize = 512;
    inAnalyser.smoothingTimeConstant = 0.74;
    source.connect(inAnalyser);
    inputAnalyserRef.current = inAnalyser;

    const zeroGain = inCtx.createGain();
    zeroGain.gain.value = 0;
    zeroGain.connect(inCtx.destination);

    if (inCtx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      const workletCode = `
        class PcmCaptureProcessor extends AudioWorkletProcessor {
          constructor() {
            super();
            this._buf = new Float32Array(2048);
            this._offset = 0;
          }
          process(inputs) {
            const ch = inputs[0] && inputs[0][0];
            if (!ch) return true;
            for (let i = 0; i < ch.length; i++) {
              this._buf[this._offset++] = ch[i];
              if (this._offset >= this._buf.length) {
                this.port.postMessage(this._buf.slice(0));
                this._offset = 0;
              }
            }
            return true;
          }
        }
        registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
      `;
      const blobUrl = URL.createObjectURL(
        new Blob([workletCode], { type: 'application/javascript' }),
      );
      workletUrlRef.current = blobUrl;
      await inCtx.audioWorklet.addModule(blobUrl);
      const workletNode = new AudioWorkletNode(inCtx, 'pcm-capture-processor');
      workletNode.port.onmessage = (ev: MessageEvent<Float32Array>) => {
        if (ev.data) sendAudioChunk(ev.data);
      };
      source.connect(workletNode);
      workletNode.connect(zeroGain);
      processorRef.current = workletNode;
      return;
    }

    const legacy = inCtx.createScriptProcessor(4096, 1, 1);
    legacy.onaudioprocess = (e) => {
      sendAudioChunk(e.inputBuffer.getChannelData(0));
    };
    source.connect(legacy);
    legacy.connect(zeroGain);
    processorRef.current = legacy;
  }, [sendAudioChunk]);

  const markConnected = useCallback(
    (kind: LiveSessionKind) => {
      setSessionKind(kind);
      wsReadyForAudioRef.current = kind !== 'handsfree-turn';
      setConn('live');
      setMode('listening');

      // Seed the newly connected Live WebSocket with the latest photo/frame if one exists in chat
      if (kind !== 'handsfree-turn' && latestVisionImagesRef.current.length > 0) {
        const recentImg = latestVisionImagesRef.current[0];
        if (recentImg?.data) {
          sendRealtimeVideoPayload(recentImg.data, recentImg.mimeType);
        }
      }

      const curSettings = settingsRef.current;
      if (curSettings.general.soundEffectsEnabled !== false) {
        playAppSound('voice_connect', {
          enabled: true,
          volume: curSettings.general.soundVolume ?? 0.85,
        });
      }
    },
    [sendRealtimeVideoPayload],
  );

  const decodeWsJson = async (data: unknown): Promise<Record<string, unknown> | null> => {
    try {
      if (typeof data === 'string') return JSON.parse(data) as Record<string, unknown>;
      if (data instanceof Blob) return JSON.parse(await data.text()) as Record<string, unknown>;
      if (data instanceof ArrayBuffer) {
        return JSON.parse(new TextDecoder().decode(data)) as Record<string, unknown>;
      }
    } catch {
      return null;
    }
    return null;
  };

  const runTurnChatAndSpeak = useCallback(
    async (
      text: string,
      via: 'voice' | 'typed',
      attachments?: ChatAttachment[],
      promptOverride?: string,
    ) => {
      const prepared = prepareLiveTurnInput(text, attachments);
      if (!prepared.displayText && !prepared.hasMedia) return;

      const effectivePrompt = (promptOverride || prepared.modelPrompt || prepared.displayText).trim();
      const barcodeContext = latestBarcodeNoteRef.current
        ? `\n[Live detected barcode/QR in view: ${latestBarcodeNoteRef.current}]`
        : '';

      if (prepared.images.length > 0) {
        latestVisionImagesRef.current = prepared.images.map((img) => ({
          data: img.data,
          mimeType: img.mimeType,
          capturedAt: Date.now(),
        }));
      }

      ensureOutputAudioReady();
      setErrorMsg(null);
      onAppendRef.current(
        'user',
        prepared.displayText,
        via,
        attachments && attachments.length > 0 ? attachments : undefined,
      );

      const onlyImagesOrNoFiles = !attachments || attachments.every((a) => a.kind === 'image');

      // When Live WebSocket is active and turn is voice/text/image (no non-image docs),
      // stream visual frame(s) + prompt natively into the Live session so follow-up voice turns
      // maintain full multimodal visual memory without losing live call awareness.
      if (
        onlyImagesOrNoFiles &&
        connRef.current === 'live' &&
        wsRef.current?.readyState === WebSocket.OPEN
      ) {
        setMode('thinking');
        for (const img of prepared.images) {
          sendRealtimeVideoPayload(img.data, img.mimeType);
        }
        const liveText = `${effectivePrompt}${barcodeContext}`.trim();
        if (wsModeRef.current === 'direct') {
          wsRef.current.send(JSON.stringify({ realtimeInput: { text: liveText } }));
        } else {
          wsRef.current.send(JSON.stringify({ type: 'text', text: liveText }));
        }
        return;
      }

      setMode('thinking');
      const curAssistant = assistantRef.current;
      const curSettings = settingsRef.current;
      const curMemories = memoriesRef.current;
      const curMessages = sharedMessagesRef.current;

      // In fallback hands-free turn mode or document turns, keep the latest image or live camera
      // frame attached automatically during follow-up turns so visual continuity never drops.
      const recentVisionAgeMs =
        latestVisionImagesRef.current.length > 0
          ? Date.now() - latestVisionImagesRef.current[0].capturedAt
          : Infinity;
      const fallbackImages =
        prepared.images.length > 0
          ? prepared.images
          : visionActiveRef.current || recentVisionAgeMs < 180_000
            ? latestVisionImagesRef.current.slice(0, 1).map((img) => ({
                data: img.data,
                mimeType: img.mimeType,
              }))
            : [];

      turnAbortRef.current?.abort();
      const controller = new AbortController();
      turnAbortRef.current = controller;

      try {
        const resp = await fetch(apiUrl('/api/chat'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            message: `${effectivePrompt}${barcodeContext}`.trim(),
            assistantId: curAssistant,
            addressMeAs: curSettings.general.addressMeAs,
            responseStyle: 'friendly',
            replyLanguage: curSettings.ai.replyLanguage,
            memories: curSettings.ai.useMemoryInReplies ? curMemories : [],
            useMemory: curSettings.ai.useMemoryInReplies,
            webSearchEnabled: curSettings.ai.webSearchEnabled,
            jarvisName: curSettings.ai.jarvisName,
            haniaName: curSettings.ai.haniaName,
            assistantAccess: curSettings.ai.assistantAccess,
            clientLocalTime: new Date().toLocaleString(),
            images: fallbackImages.length > 0 ? fallbackImages : undefined,
            history: curMessages.slice(-10).map((m) => ({
              role: m.role,
              assistantId: m.assistantId,
              content:
                m.attachments && m.attachments.length > 0
                  ? `${m.content} [${m.attachments.map((a) => `${a.kind}: ${a.name}`).join(', ')}]`
                  : m.content,
              hasSources: Array.isArray(m.sources) && m.sources.length > 0,
            })),
          }),
        });

        if (!resp.ok || !resp.body) {
          const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || `Request failed (${resp.status}).`);
        }

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        let fullReply = '';

        const parseEv = (rawEv: string) => {
          const line = rawEv.split('\n').find((l) => l.startsWith('data:'));
          if (!line) return;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) return;
          const payload = JSON.parse(jsonStr) as { type: string; text?: string; error?: string };
          if (payload.type === 'delta' && payload.text) {
            fullReply += payload.text;
            onDeltaRef.current?.(fullReply);
          } else if (payload.type === 'error') {
            throw new Error(payload.error || 'AI service error.');
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const parts = buf.split('\n\n');
          buf = parts.pop() ?? '';
          for (const p of parts) parseEv(p);
        }
        if (buf.trim()) parseEv(buf);

        // Also seed any images analyzed via /api/chat into the Live WS session if open
        if (
          prepared.images.length > 0 &&
          connRef.current === 'live' &&
          wsRef.current?.readyState === WebSocket.OPEN
        ) {
          for (const img of prepared.images) {
            sendRealtimeVideoPayload(img.data, img.mimeType);
          }
        }

        if (fullReply.trim()) {
          onAppendRef.current('assistant', fullReply, 'voice');
          if (speakerRef.current) {
            const voice = getVoiceForAssistant(curAssistant, curSettings);
            try {
              const ttsResp = await fetch(apiUrl('/api/tts'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: controller.signal,
                body: JSON.stringify({ text: fullReply, assistantId: curAssistant, voice }),
              });
              if (ttsResp.ok) {
                const ttsData = (await ttsResp.json()) as { audioBase64?: string | null; fallback?: string };
                if (ttsData.audioBase64) {
                  const played = await playEncodedTtsAudio(ttsData.audioBase64);
                  if (played) return;
                }
              }
            } catch {
              // Fall through to browser speech synthesis below
            }

            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
              window.speechSynthesis.cancel();
              const utter = new SpeechSynthesisUtterance(
                fullReply.replace(/```[\s\S]*?```/g, ' ').replace(/[#*_`>]/g, '').slice(0, 1200),
              );
              utter.volume = volumeRef.current;
              utter.rate = speedRef.current;
              utter.onstart = () => setMode('speaking');
              utter.onend = () => {
                setMode('listening');
                if (handsfreeLoopRef.current && !mutedRef.current) {
                  scheduleTurnRestartRef.current();
                }
              };
              utter.onerror = () => {
                setMode('listening');
                if (handsfreeLoopRef.current && !mutedRef.current) {
                  scheduleTurnRestartRef.current();
                }
              };
              window.speechSynthesis.speak(utter);
              return;
            }
          }
        }

        setMode('listening');
        if (handsfreeLoopRef.current && !mutedRef.current) {
          scheduleTurnRestartRef.current();
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setMode('listening');
        setErrorMsg(err instanceof Error ? err.message : 'Unable to reach voice AI service.');
        if (handsfreeLoopRef.current && !mutedRef.current) {
          scheduleTurnRestartRef.current();
        }
      }
    },
    [ensureOutputAudioReady, playEncodedTtsAudio, sendRealtimeVideoPayload],
  );

  const sendLensInspect = useCallback(
    (opts: { displayText: string; modelPrompt: string; attachments: ChatAttachment[] }) =>
      runTurnChatAndSpeak(opts.displayText, 'voice', opts.attachments, opts.modelPrompt),
    [runTurnChatAndSpeak],
  );

  const startHandsFreeTurnMode = useCallback(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      // Allow typed voice interaction with live audio orb + TTS even if Web SpeechRecognition is absent
      handsfreeLoopRef.current = true;
      markConnected('handsfree-turn');
      setErrorMsg(null);
      return true;
    }

    const launchRecognition = () => {
      if (!handsfreeLoopRef.current || mutedRef.current || modeRef.current !== 'listening') return;
      try {
        const rec = new SR();
        rec.lang = settingsRef.current.voice.listeningLanguage === 'Urdu' ? 'ur-PK' : 'en-US';
        rec.interimResults = true;
        rec.continuous = false;

        let finalText = '';
        rec.onresult = (ev) => {
          const results = ev.results;
          if (!results) return;
          let interim = '';
          for (let i = ev.resultIndex ?? 0; i < results.length; i += 1) {
            const item = results[i];
            const t = item?.[0]?.transcript || '';
            if (item?.isFinal) finalText += ` ${t}`;
            else interim += ` ${t}`;
          }
          setInterimTranscript(interim.trim() || finalText.trim());
        };
        rec.onerror = (ev) => {
          if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
            handsfreeLoopRef.current = false;
            setConn('error');
            setErrorMsg('Microphone permission was denied.');
            return;
          }
        };
        rec.onend = () => {
          const spoken = finalText.trim();
          setInterimTranscript('');
          if (spoken) {
            void runTurnChatAndSpeak(spoken, 'voice');
            return;
          }
          if (handsfreeLoopRef.current && !mutedRef.current && modeRef.current === 'listening') {
            restartRecTimerRef.current = window.setTimeout(launchRecognition, 280);
          }
        };
        recognitionRef.current = rec;
        rec.start();
      } catch {
        // Ignore transient recognition start race
      }
    };

    scheduleTurnRestartRef.current = () => {
      if (restartRecTimerRef.current) window.clearTimeout(restartRecTimerRef.current);
      restartRecTimerRef.current = window.setTimeout(launchRecognition, 260);
    };

    handsfreeLoopRef.current = true;
    markConnected('handsfree-turn');
    setErrorMsg(null);
    launchRecognition();
    return true;
  }, [markConnected, runTurnChatAndSpeak]);

  const startProxyWebSocket = useCallback((historySummary: string) => {
    const proxyUrl = resolveLiveProxyWsUrl(
      getApiBaseUrl(),
      typeof window !== 'undefined' ? window.location : undefined,
    );
    if (!proxyUrl) {
      startHandsFreeTurnMode();
      return;
    }

    wsModeRef.current = 'proxy';
    const ws = new WebSocket(proxyUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      const curSettings = settingsRef.current;
      const voice = getVoiceForAssistant(assistantRef.current, curSettings);
      ws.send(
        JSON.stringify({
          type: 'start',
          assistantId: assistantRef.current,
          voice,
          addressMeAs: curSettings.general.addressMeAs,
          replyLanguage: curSettings.ai.replyLanguage,
          memories: curSettings.ai.useMemoryInReplies ? memoriesRef.current : [],
          useMemory: curSettings.ai.useMemoryInReplies,
          jarvisName: curSettings.ai.jarvisName,
          haniaName: curSettings.ai.haniaName,
          assistantAccess: curSettings.ai.assistantAccess,
          historySummary,
        }),
      );
    };

    ws.onmessage = async (ev) => {
      const msg = await decodeWsJson(ev.data);
      if (!msg) return;
      if (msg.type === 'connected') {
        markConnected('proxy-ws');
      } else if (msg.type === 'audio' && typeof msg.audio === 'string') {
        schedulePcmChunk(msg.audio);
      } else if (msg.type === 'inputTranscript' && typeof msg.text === 'string') {
        onAppendRef.current('user', msg.text.trim(), 'voice');
        setMode('thinking');
      } else if (msg.type === 'outputTranscript' && typeof msg.text === 'string') {
        onAppendRef.current('assistant', msg.text.trim(), 'voice');
      } else if (msg.type === 'interrupted') {
        stopAudioPlayback();
        setMode('listening');
      } else if (msg.type === 'turnComplete') {
        if (activeSourcesRef.current.size === 0) setMode('listening');
      } else if (msg.type === 'error') {
        startHandsFreeTurnMode();
      } else if (msg.type === 'closed') {
        setConn((prev) => (prev === 'error' ? prev : 'idle'));
      }
    };

    ws.onerror = () => {
      startHandsFreeTurnMode();
    };

    ws.onclose = () => {
      wsReadyForAudioRef.current = false;
      if (!handsfreeLoopRef.current) {
        setConn((prev) => (prev === 'connecting' || prev === 'live' ? 'idle' : prev));
      }
    };
  }, [markConnected, schedulePcmChunk, startHandsFreeTurnMode, stopAudioPlayback]);

  const start = useCallback(async () => {
    cleanupSession();
    setErrorMsg(null);
    setConn('connecting');
    setMode('listening');
    setMuted(false);
    ensureOutputAudioReady();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      await attachMicAnalyser(stream);
    } catch {
      setConn('error');
      setErrorMsg(
        'Microphone access was denied or unavailable. Check permissions or type a message.',
      );
      return;
    }

    const curSettings = settingsRef.current;
    const historySummary = formatConversationLiveHistory(sharedMessagesRef.current, 8);

    try {
      const voice = getVoiceForAssistant(assistantRef.current, curSettings);
      const tokenResp = await fetch(apiUrl('/api/live-token'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assistantId: assistantRef.current,
          voice,
          addressMeAs: curSettings.general.addressMeAs,
          replyLanguage: curSettings.ai.replyLanguage,
          memories: curSettings.ai.useMemoryInReplies ? memoriesRef.current : [],
          useMemory: curSettings.ai.useMemoryInReplies,
          jarvisName: curSettings.ai.jarvisName,
          haniaName: curSettings.ai.haniaName,
          assistantAccess: curSettings.ai.assistantAccess,
          historySummary,
        }),
      });

      if (!tokenResp.ok) {
        throw new Error(`live-token unavailable (${tokenResp.status})`);
      }
      const tokenData = (await tokenResp.json()) as {
        token?: string;
        wsUrl?: string;
        model?: string;
      };
      if (!tokenData.token || !tokenData.wsUrl || !tokenData.model) {
        throw new Error('Invalid live token response');
      }

      wsModeRef.current = 'direct';
      const ws = new WebSocket(
        `${tokenData.wsUrl}?access_token=${encodeURIComponent(tokenData.token)}`,
      );
      wsRef.current = ws;

      let opened = false;
      ws.onopen = () => {
        ws.send(JSON.stringify({ setup: { model: tokenData.model } }));
      };

      ws.onmessage = async (ev) => {
        const msg = await decodeWsJson(ev.data);
        if (!msg) return;

        if (msg.setupComplete) {
          opened = true;
          markConnected('gemini-live');
          return;
        }

        const sc = msg.serverContent as
          | {
              inputTranscription?: { text?: string };
              outputTranscription?: { text?: string };
              modelTurn?: { parts?: Array<{ inlineData?: { data?: string } }> };
              interrupted?: boolean;
              turnComplete?: boolean;
            }
          | undefined;

        if (sc?.inputTranscription?.text) {
          onAppendRef.current('user', sc.inputTranscription.text.trim(), 'voice');
          setMode('thinking');
        }
        if (sc?.outputTranscription?.text) {
          onAppendRef.current('assistant', sc.outputTranscription.text.trim(), 'voice');
        }
        for (const part of sc?.modelTurn?.parts ?? []) {
          if (part.inlineData?.data) {
            schedulePcmChunk(part.inlineData.data);
          }
        }
        if (sc?.interrupted) {
          stopAudioPlayback();
          setMode('listening');
        }
        if (sc?.turnComplete && activeSourcesRef.current.size === 0) {
          setMode('listening');
        }
      };

      ws.onerror = () => {
        if (!opened) {
          startProxyWebSocket(historySummary);
        } else {
          setErrorMsg('Live voice connection interrupted. Switched to voice turn mode.');
          startHandsFreeTurnMode();
        }
      };

      ws.onclose = (ev) => {
        wsReadyForAudioRef.current = false;
        if (!opened && ev.code !== 1000) {
          startProxyWebSocket(historySummary);
          return;
        }
        if (ev.code !== 1000 && ev.code !== 1005 && connRef.current === 'live') {
          startHandsFreeTurnMode();
          return;
        }
        if (!handsfreeLoopRef.current) {
          setConn((prev) => (prev === 'connecting' || prev === 'live' ? 'idle' : prev));
        }
      };
    } catch {
      startProxyWebSocket(historySummary);
    }
  }, [
    attachMicAnalyser,
    cleanupSession,
    ensureOutputAudioReady,
    markConnected,
    schedulePcmChunk,
    startHandsFreeTurnMode,
    startProxyWebSocket,
    stopAudioPlayback,
  ]);

  const end = useCallback(() => {
    cleanupSession();
    visionActiveRef.current = false;
    latestBarcodeNoteRef.current = '';
    setConn('idle');
    setMode('listening');
    setMuted(false);
    setErrorMsg(null);
  }, [cleanupSession]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (handsfreeLoopRef.current) {
        if (next) {
          try {
            recognitionRef.current?.stop();
          } catch {}
        } else if (modeRef.current === 'listening') {
          scheduleTurnRestartRef.current();
        }
      }
      return next;
    });
  }, []);

  const toggleSpeaker = useCallback(() => {
    setSpeakerOn((prev) => {
      if (prev) stopAudioPlayback();
      return !prev;
    });
  }, [stopAudioPlayback]);

  const pulseOrb = useCallback(() => {
    setHoloPulseNonce((n) => n + 1);
  }, []);

  const orbState: HologramState = previewPlaying
    ? 'speaking'
    : conn === 'idle' || conn === 'error'
      ? mode === 'thinking' || mode === 'speaking'
        ? mode
        : 'idle'
      : conn === 'connecting'
        ? 'connecting'
        : muted && mode === 'listening'
          ? 'idle'
          : mode;

  return {
    conn,
    mode,
    orbState,
    sessionKind,
    previewPlaying,
    muted,
    speakerOn,
    micLevel,
    errorMsg,
    interimTranscript,
    holoPulseNonce,
    inputAnalyserRef,
    outputAnalyserRef,
    start,
    end,
    toggleMute,
    toggleSpeaker,
    togglePreviewVoice,
    sendText: (txt: string, attachments?: ChatAttachment[]) =>
      runTurnChatAndSpeak(txt, 'typed', attachments),
    sendVideoFrame,
    sendLensInspect,
    setVisionActive,
    syncBarcodeContext,
    pulseOrb,
    stopAudioPlayback,
  };
}
