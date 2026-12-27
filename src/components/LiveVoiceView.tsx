import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  AudioLines,
  Keyboard,
  MessageSquare,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AppSettings, AssistantId, ChatMessage, MemoryItem } from '../types.ts';
import {
  formatAssistantLabel,
  getVoiceForAssistant,
  resolveAssistantDisplayName,
} from '../utils/assistant.ts';
import { MiniOrbDot } from './JarvisLogo.tsx';
import { HologramCanvas } from './HologramCanvas.tsx';
import { playAppSound } from '../utils/sounds.ts';
import { apiUrl } from '../utils/appRelease.ts';
import type { DrawerDragTargets } from '../utils/navigation.ts';

interface LiveVoiceViewProps {
  activeAssistant: AssistantId;
  effectiveTheme?: 'light' | 'dark';
  memories: MemoryItem[];
  sharedMessages: ChatMessage[];
  settings: AppSettings;
  chatOpen?: boolean;
  onChatOpenChange?: (open: boolean) => void;
  onInputActiveChange?: (active: boolean) => void;
  onSwitchAssistant: (id: AssistantId) => void;
  onAppendSharedMessage: (role: 'user' | 'assistant', text: string, via: 'voice' | 'typed') => void;
  drawerDragTargetsRef?: React.MutableRefObject<DrawerDragTargets>;
}

type ConnState = 'idle' | 'connecting' | 'live' | 'error';
type OrbMode = 'listening' | 'thinking' | 'speaking';

interface LiveTranscriptItem {
  id: string;
  role: 'sys' | 'user' | 'assistant';
  assistantId?: AssistantId;
  via: 'voice' | 'typed';
  text: string;
}

function floatTo16BitPcmBase64(input: Float32Array): string {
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

function base64PcmToFloat32(base64: string): Float32Array {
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

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export const LiveVoiceView: React.FC<LiveVoiceViewProps> = ({
  activeAssistant,
  effectiveTheme = 'dark',
  memories,
  sharedMessages,
  settings,
  chatOpen: controlledChatOpen,
  onChatOpenChange,
  onInputActiveChange,
  onSwitchAssistant: _onSwitchAssistant,
  onAppendSharedMessage,
  drawerDragTargetsRef,
}) => {
  const [conn, setConn] = useState<ConnState>('idle');
  const [mode, setMode] = useState<OrbMode>('listening');
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [internalChatOpen, setInternalChatOpen] = useState(false);
  const chatOpen = controlledChatOpen ?? internalChatOpen;
  const setChatOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const value = typeof next === 'function' ? next(chatOpen) : next;
    if (onChatOpenChange) onChatOpenChange(value);
    else setInternalChatOpen(value);
  };
  const [draft, setDraft] = useState('');
  const [transcriptFocused, setTranscriptFocused] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [holoPulseNonce, setHoloPulseNonce] = useState(0);
  const [items, setItems] = useState<LiveTranscriptItem[]>([
    {
      id: 'sys_start',
      role: 'sys',
      via: 'voice',
      text: `Live voice · ${resolveAssistantDisplayName(activeAssistant, settings)}`,
    },
  ]);

  const wsRef = useRef<WebSocket | null>(null);
  const liveTouchRef = useRef<{ x: number; y: number; active: boolean; lastDx: number } | null>(null);
  const liveAsideRef = useRef<HTMLElement | null>(null);
  const liveBackdropRef = useRef<HTMLDivElement | null>(null);
  const setLiveAsideNode = (el: HTMLElement | null) => {
    liveAsideRef.current = el;
    if (drawerDragTargetsRef) drawerDragTargetsRef.current.aside = el;
  };
  const setLiveBackdropNode = (el: HTMLDivElement | null) => {
    liveBackdropRef.current = el;
    if (drawerDragTargetsRef) drawerDragTargetsRef.current.backdrop = el;
  };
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
  const mutedRef = useRef(muted);
  const speakerRef = useRef(speakerOn);
  const volumeRef = useRef(settings.voice.volume);
  const assistantRef = useRef(activeAssistant);
  const connRef = useRef(conn);
  const previewTimerRef = useRef<number | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);

  mutedRef.current = muted;
  speakerRef.current = speakerOn;
  volumeRef.current = settings.voice.volume;
  assistantRef.current = activeAssistant;
  connRef.current = conn;

  const isHania = activeAssistant === 'hania';
  const assistantDisplayName = resolveAssistantDisplayName(activeAssistant, settings);
  const assistantDisplayLabel = formatAssistantLabel(activeAssistant, settings);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [items.length]);

  useEffect(() => {
    onInputActiveChange?.(transcriptFocused || draft.trim().length > 0);
  }, [transcriptFocused, draft, onInputActiveChange]);

  const ensureOutputAudioReady = () => {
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
  };

  const stopAudioPlayback = () => {
    if (previewTimerRef.current) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    setPreviewPlaying(false);
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore already stopped sources
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current && outputCtxRef.current.state !== 'closed') {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    }
  };

  const cleanupSession = () => {
    wsReadyForAudioRef.current = false;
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
  };

  useEffect(() => {
    return () => {
      onInputActiveChange?.(false);
      cleanupSession();
    };
  }, [onInputActiveChange]);

  const playAudioBuffer = (buffer: AudioBuffer) => {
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
      }
    };
  };

  const schedulePcmChunk = (base64: string) => {
    if (!speakerRef.current) return;
    const { outCtx } = ensureOutputAudioReady();
    const floatData = base64PcmToFloat32(base64);
    const buffer = outCtx.createBuffer(1, floatData.length, 24000);
    buffer.getChannelData(0).set(floatData);
    playAudioBuffer(buffer);
  };

  const playEncodedTtsAudio = async (base64Audio: string) => {
    if (!speakerRef.current) return;
    try {
      const { outCtx } = ensureOutputAudioReady();
      const decoded = await outCtx.decodeAudioData(base64ToArrayBuffer(base64Audio));
      playAudioBuffer(decoded);
    } catch {
      // Ignore audio decode fallback failures
    }
  };

  // Real Web Audio multi-harmonic voice formant synthesis routed directly through outputAnalyserRef
  const handlePreviewVoice = () => {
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
  };

  const sendAudioChunk = (channel: Float32Array) => {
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
  };

  const attachMicAnalyser = async (stream: MediaStream) => {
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

    // Route through a muted GainNode so capture stays alive with zero speaker echo
    const zeroGain = inCtx.createGain();
    zeroGain.gain.value = 0;
    zeroGain.connect(inCtx.destination);

    // Prefer modern AudioWorkletNode (avoids ScriptProcessorNode deprecation warning)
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

    // Legacy fallback only for browsers without AudioWorklet
    const legacy = inCtx.createScriptProcessor(4096, 1, 1);
    legacy.onaudioprocess = (e) => {
      sendAudioChunk(e.inputBuffer.getChannelData(0));
    };
    source.connect(legacy);
    legacy.connect(zeroGain);
    processorRef.current = legacy;
  };

  const handleAssistantTranscript = (rawText: string) => {
    const text = rawText.trim();
    if (!text) return;
    setItems((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === 'assistant' && last.via === 'voice') {
        return [...prev.slice(0, -1), { ...last, text: `${last.text} ${text}`.trim() }];
      }
      return [
        ...prev,
        {
          id: `at_${Date.now()}_${Math.random()}`,
          role: 'assistant',
          assistantId: assistantRef.current,
          via: 'voice',
          text,
        },
      ];
    });
    onAppendSharedMessage('assistant', text, 'voice');
  };

  const handleUserTranscript = (rawText: string) => {
    const text = rawText.trim();
    if (!text) return;
    setItems((prev) => [
      ...prev,
      { id: `ut_${Date.now()}_${Math.random()}`, role: 'user', via: 'voice', text },
    ]);
    onAppendSharedMessage('user', text, 'voice');
    setMode('thinking');
  };

  const markConnected = () => {
    wsReadyForAudioRef.current = true;
    setConn('live');
    setMode('listening');
    if (settings.general.soundEffectsEnabled !== false) {
      playAppSound('voice_connect', {
        enabled: true,
        volume: settings.general.soundVolume ?? 0.85,
      });
    }
    setItems((prev) => [
      ...prev,
      {
        id: `sys_${Date.now()}`,
        role: 'sys',
        via: 'voice',
        text: `Connected to ${resolveAssistantDisplayName(assistantRef.current, settings)}`,
      },
    ]);
  };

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

  const startProxyWebSocket = (historySummary: string) => {
    wsModeRef.current = 'proxy';
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/api/live`);
    wsRef.current = ws;

    ws.onopen = () => {
      const voice = getVoiceForAssistant(assistantRef.current, settings);
      ws.send(
        JSON.stringify({
          type: 'start',
          assistantId: assistantRef.current,
          voice,
          addressMeAs: settings.general.addressMeAs,
          replyLanguage: settings.ai.replyLanguage,
          memories: settings.ai.useMemoryInReplies ? memories : [],
          useMemory: settings.ai.useMemoryInReplies,
          jarvisName: settings.ai.jarvisName,
          haniaName: settings.ai.haniaName,
          assistantAccess: settings.ai.assistantAccess,
          historySummary,
        }),
      );
    };

    ws.onmessage = async (ev) => {
      const msg = await decodeWsJson(ev.data);
      if (!msg) return;
      if (msg.type === 'connected') {
        markConnected();
      } else if (msg.type === 'audio' && typeof msg.audio === 'string') {
        schedulePcmChunk(msg.audio);
      } else if (msg.type === 'inputTranscript' && typeof msg.text === 'string') {
        handleUserTranscript(msg.text);
      } else if (msg.type === 'outputTranscript' && typeof msg.text === 'string') {
        handleAssistantTranscript(msg.text);
      } else if (msg.type === 'interrupted') {
        stopAudioPlayback();
        setMode('listening');
      } else if (msg.type === 'turnComplete') {
        if (activeSourcesRef.current.size === 0) setMode('listening');
      } else if (msg.type === 'error' && typeof msg.error === 'string') {
        setErrorMsg(msg.error);
        setConn('error');
        cleanupSession();
      } else if (msg.type === 'closed') {
        setConn((prev) => (prev === 'error' ? prev : 'idle'));
      }
    };

    ws.onerror = () => {
      setErrorMsg('Unable to connect to live voice. Check server configuration or type below.');
      setConn('error');
      cleanupSession();
    };

    ws.onclose = () => {
      wsReadyForAudioRef.current = false;
      setConn((prev) => (prev === 'connecting' || prev === 'live' ? 'idle' : prev));
    };
  };

  const startLive = async () => {
    cleanupSession();
    setErrorMsg(null);
    setConn('connecting');
    setMode('listening');

    // Unlock output Web Audio context synchronously during click gesture
    ensureOutputAudioReady();

    // 1. Acquire microphone and attach real-time AudioWorklet + AnalyserNode
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      await attachMicAnalyser(stream);
    } catch {
      setConn('error');
      setErrorMsg(
        'Microphone access was denied or unavailable. Type a prompt in Conversation or tap Test Voice to run spoken audio.',
      );
      return;
    }

    const historySummary = sharedMessages
      .slice(-8)
      .map(
        (m) =>
          `${m.role === 'user' ? 'User' : (m.assistantId || 'jarvis').toUpperCase()}: ${m.content.slice(0, 260)}`,
      )
      .join('\n');

    // 2. Mint single-use constrained ephemeral token (works on Vercel serverless & Node alike)
    try {
      const voice = getVoiceForAssistant(assistantRef.current, settings);
      const tokenResp = await fetch(apiUrl('/api/live-token'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assistantId: assistantRef.current,
          voice,
          addressMeAs: settings.general.addressMeAs,
          replyLanguage: settings.ai.replyLanguage,
          memories: settings.ai.useMemoryInReplies ? memories : [],
          useMemory: settings.ai.useMemoryInReplies,
          jarvisName: settings.ai.jarvisName,
          haniaName: settings.ai.haniaName,
          assistantAccess: settings.ai.assistantAccess,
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
        throw new Error('Invalid live session token response.');
      }

      wsModeRef.current = 'direct';
      const ws = new WebSocket(
        `${tokenData.wsUrl}?access_token=${encodeURIComponent(tokenData.token)}`,
      );
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ setup: { model: tokenData.model } }));
      };

      ws.onmessage = async (ev) => {
        const msg = await decodeWsJson(ev.data);
        if (!msg) return;

        if (msg.setupComplete) {
          markConnected();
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
          handleUserTranscript(sc.inputTranscription.text);
        }
        if (sc?.outputTranscription?.text) {
          handleAssistantTranscript(sc.outputTranscription.text);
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
        setErrorMsg('Live voice connection interrupted. Please try again or type below.');
        setConn('error');
        cleanupSession();
      };

      ws.onclose = (ev) => {
        wsReadyForAudioRef.current = false;
        if (ev.code !== 1000 && ev.code !== 1005 && connRef.current !== 'error') {
          setErrorMsg(ev.reason || 'Live voice session closed unexpectedly.');
          setConn('error');
          cleanupSession();
          return;
        }
        setConn((prev) => (prev === 'connecting' || prev === 'live' ? 'idle' : prev));
      };
    } catch {
      // Fallback to Node server WebSocket proxy (/api/live) when running on dedicated Node host
      startProxyWebSocket(historySummary);
    }
  };

  const handleEnd = () => {
    cleanupSession();
    setConn('idle');
    setMode('listening');
    setMuted(false);
    setChatOpen(false);
    setErrorMsg(null);
  };

  const handleSendText = async () => {
    const text = draft.trim();
    if (!text) return;

    ensureOutputAudioReady();
    setDraft('');
    setErrorMsg(null);
    setItems((prev) => [
      ...prev,
      { id: `u_${Date.now()}`, role: 'user', via: 'typed', text },
    ]);
    onAppendSharedMessage('user', text, 'typed');

    if (conn === 'live' && wsRef.current?.readyState === WebSocket.OPEN) {
      setMode('thinking');
      if (wsModeRef.current === 'direct') {
        wsRef.current.send(JSON.stringify({ realtimeInput: { text } }));
      } else {
        wsRef.current.send(JSON.stringify({ type: 'text', text }));
      }
      return;
    }

    // Also allow full spoken AI replies via /api/chat + /api/tts when typing while not in mic session
    setMode('thinking');
    const replyId = `at_${Date.now()}_${Math.random()}`;
    const curAssistant = assistantRef.current;

    try {
      const resp = await fetch(apiUrl('/api/chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          assistantId: curAssistant,
          addressMeAs: settings.general.addressMeAs,
          responseStyle: 'friendly',
          replyLanguage: settings.ai.replyLanguage,
          memories: settings.ai.useMemoryInReplies ? memories : [],
          useMemory: settings.ai.useMemoryInReplies,
          webSearchEnabled: settings.ai.webSearchEnabled,
          jarvisName: settings.ai.jarvisName,
          haniaName: settings.ai.haniaName,
          assistantAccess: settings.ai.assistantAccess,
          clientLocalTime: new Date().toLocaleString(),
          history: sharedMessages.slice(-10).map((m) => ({
            role: m.role,
            assistantId: m.assistantId,
            content: m.content,
            hasSources: Array.isArray(m.sources) && m.sources.length > 0,
          })),
        }),
      });

      if (!resp.ok || !resp.body) {
        const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `Request failed (${resp.status}).`);
      }

      setItems((prev) => [
        ...prev,
        { id: replyId, role: 'assistant', assistantId: curAssistant, via: 'voice', text: '' },
      ]);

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
          const snap = fullReply;
          setItems((prev) => prev.map((it) => (it.id === replyId ? { ...it, text: snap } : it)));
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

      if (fullReply.trim()) {
        onAppendSharedMessage('assistant', fullReply, 'voice');
        if (speakerRef.current) {
          const voice = getVoiceForAssistant(curAssistant, settings);
          const ttsResp = await fetch(apiUrl('/api/tts'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: fullReply, assistantId: curAssistant, voice }),
          });
          if (ttsResp.ok) {
            const ttsData = (await ttsResp.json()) as { audioBase64?: string | null; fallback?: string };
            if (ttsData.audioBase64) {
              await playEncodedTtsAudio(ttsData.audioBase64);
              return;
            }
            if (ttsData.fallback === 'browser' && 'speechSynthesis' in window) {
              window.speechSynthesis.cancel();
              const utter = new SpeechSynthesisUtterance(
                fullReply.replace(/```[\s\S]*?```/g, ' ').replace(/[#*_`>]/g, '').slice(0, 1200),
              );
              utter.volume = settings.voice.volume;
              utter.rate = settings.voice.speechSpeed;
              utter.onstart = () => setMode('speaking');
              utter.onend = () => setMode('listening');
              utter.onerror = () => setMode('listening');
              window.speechSynthesis.speak(utter);
              return;
            }
          }
        }
      }
      setMode('listening');
    } catch (err) {
      setMode('listening');
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach voice AI service.');
    }
  };

  const orbState: 'idle' | 'connecting' | OrbMode = previewPlaying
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

  const accentGold = isHania ? '#FF8FB1' : '#FFC145';
  const accentGlow = isHania ? 'rgba(255, 143, 177, 0.45)' : 'rgba(255, 166, 48, 0.45)';
  const accentBorder = isHania ? '#59293D' : '#523414';

  const stateLabels = {
    idle: conn === 'error' ? 'DISCONNECTED' : 'STANDBY',
    connecting: 'CONNECTING',
    listening: muted ? 'MIC MUTED' : 'LISTENING',
    thinking: 'THINKING',
    speaking: previewPlaying ? 'VOICE ACTIVE' : 'SPEAKING',
  };

  const isDark = effectiveTheme === 'dark';

  let capMain = `Talk to ${assistantDisplayName}`;
  let capSub = 'Tap Start live voice to speak hands-free, or test hologram visualization.';
  if (previewPlaying) {
    capMain = `${assistantDisplayName} vocal waveform active`;
    capSub = 'Real-time frequency and time-domain modulation driving the 3D hologram.';
  } else if (conn === 'connecting') {
    capMain = `Connecting to ${assistantDisplayName}…`;
    capSub = 'Opening a live audio session.';
  } else if (conn === 'error') {
    capMain = 'Voice session interrupted';
    capSub = errorMsg || 'Check microphone permission and try again.';
  } else if (orbState === 'thinking') {
    capMain = 'Thinking…';
    capSub = 'Processing your request…';
  } else if (orbState === 'speaking') {
    capMain = `${assistantDisplayName} is speaking…`;
    capSub = 'Listen on the 3D hologram or open transcript to view chat.';
  } else if (conn === 'live' && muted && mode === 'listening') {
    capMain = 'Your mic is muted';
    capSub = 'Unmute to speak, or type in the conversation drawer.';
  } else if (conn === 'live' && mode === 'listening') {
    capMain = `Listening to you…`;
    capSub = 'Speak naturally, or tap transcript to view chat.';
  }

  return (
    <div
      className={`relative flex min-h-0 flex-1 overflow-hidden ${
        isDark ? 'text-[#FFF3DC]' : 'text-[var(--text-primary)]'
      }`}
      style={{
        backgroundColor: isDark
          ? isHania
            ? '#060305'
            : '#030202'
          : 'var(--bg-editor)',
      }}
    >
      {/* Hologram Main Stage */}
      <main
        className={`${
          isDark ? (isHania ? 'lv-stage-bg-hania' : 'lv-stage-bg') : 'lv-stage-bg-light'
        } relative flex min-w-0 flex-1 flex-col items-center justify-center overflow-hidden pb-24 sm:pb-28`}
      >
        {/* Realistic Golden/Rose-Gold HUD Volumetric Hologram */}
        <div className="relative flex shrink-0 flex-col items-center justify-center">
          <HologramCanvas
            assistant={activeAssistant}
            assistantLabel={assistantDisplayLabel}
            state={orbState}
            micLevel={micLevel}
            muted={muted}
            inputAnalyserRef={inputAnalyserRef}
            outputAnalyserRef={outputAnalyserRef}
            pulseNonce={holoPulseNonce}
            onClick={() => setHoloPulseNonce((n) => n + 1)}
          />
        </div>

        {/* Clean Status & Captions */}
        <div className="mt-1 flex min-h-[76px] max-w-[540px] flex-col items-center gap-1.5 px-6 text-center">
          <div
            className="inline-flex items-center gap-2 text-[11px] font-bold tracking-[0.26em]"
            style={{
              color: conn === 'error' ? '#FF8F86' : accentGold,
            }}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                conn === 'live' || previewPlaying ? 'pulse-soft' : ''
              }`}
              style={{
                backgroundColor:
                  previewPlaying || conn === 'live'
                    ? '#4CD08A'
                    : conn === 'error'
                      ? '#FF8F86'
                      : accentGold,
              }}
            />
            {stateLabels[orbState]}
          </div>
          <div
            className={`text-[18px] leading-snug font-semibold sm:text-[20px] ${
              isDark ? 'text-[#FFF4DF]' : 'text-[var(--text-primary)]'
            }`}
          >
            {capMain}
          </div>
          <div
            className={`max-w-[460px] text-[13px] font-medium ${
              isDark ? 'text-[#A89378]' : 'text-[var(--text-muted)]'
            }`}
          >
            {capSub}
          </div>
        </div>

        {/* Bottom Dock */}
        <div className="absolute right-0 bottom-[calc(68px+env(safe-area-inset-bottom))] left-0 flex items-center justify-center gap-3 px-4 lg:bottom-[max(1.5rem,env(safe-area-inset-bottom))]">
          {(conn === 'idle' || conn === 'error') && (
            <>
              <button
                type="button"
                onClick={startLive}
                className="jv-press jv-focus flex h-13 items-center gap-2.5 rounded-full border-0 px-7 text-[15px] font-extrabold text-[#120A03] transition-transform hover:scale-[1.02]"
                style={{
                  background: isHania
                    ? 'linear-gradient(180deg, #FFA8C2, #DF537D)'
                    : 'linear-gradient(180deg, #FFD066, #F07B18)',
                  boxShadow: `0 0 32px ${accentGlow}, 0 6px 18px rgba(0,0,0,0.6)`,
                }}
              >
                <Mic size={19} /> Start live voice
              </button>

              <button
                type="button"
                onClick={handlePreviewVoice}
                aria-label={previewPlaying ? 'Stop voice hologram test' : 'Test voice hologram'}
                title={previewPlaying ? 'Stop voice test' : 'Test live voice visualization'}
                aria-pressed={previewPlaying}
                className="jv-press jv-focus flex h-13 w-13 items-center justify-center rounded-full border transition-colors"
                style={{
                  backgroundColor: previewPlaying
                    ? isHania
                      ? 'rgba(255, 143, 177, 0.2)'
                      : 'rgba(255, 193, 69, 0.2)'
                    : isDark
                      ? 'rgba(255, 255, 255, 0.06)'
                      : 'var(--bg-card-solid)',
                  borderColor: previewPlaying ? accentGold : isDark ? accentBorder : 'var(--border-card)',
                  color: previewPlaying ? accentGold : isDark ? '#FFF3DC' : 'var(--text-primary)',
                  boxShadow: isDark ? 'none' : 'var(--shadow-card)',
                }}
              >
                <AudioLines size={20} />
              </button>
            </>
          )}

          {conn === 'connecting' && (
            <button
              type="button"
              disabled
              className={`flex h-13 items-center gap-3 rounded-full border px-8 text-[14.5px] font-extrabold ${
                isDark ? 'text-[#FFF3DC]' : 'text-[var(--text-primary)]'
              }`}
              style={{
                backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'var(--bg-card-solid)',
                borderColor: isDark ? accentBorder : 'var(--border-card)',
              }}
            >
              Connecting to live voice…
            </button>
          )}

          {conn === 'live' && (
            <>
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
                aria-pressed={muted}
                className="jv-focus flex h-[52px] w-[52px] items-center justify-center rounded-full border"
                style={{
                  backgroundColor: muted
                    ? 'rgba(217,58,47,0.22)'
                    : isDark
                      ? 'rgba(255,255,255,0.07)'
                      : 'var(--bg-card-solid)',
                  borderColor: muted ? '#D93A2F' : isDark ? accentBorder : 'var(--border-card)',
                  color: muted ? '#FF8F86' : isDark ? '#FFF3DC' : 'var(--text-primary)',
                  boxShadow: isDark ? 'none' : 'var(--shadow-card)',
                }}
              >
                {muted ? <MicOff size={21} /> : <Mic size={21} />}
              </button>

              <button
                type="button"
                onClick={() => {
                  setSpeakerOn((s) => {
                    if (s) stopAudioPlayback();
                    return !s;
                  });
                }}
                aria-label={speakerOn ? 'Mute assistant voice' : 'Unmute assistant voice'}
                aria-pressed={speakerOn}
                className="jv-focus flex h-[52px] w-[52px] items-center justify-center rounded-full border"
                style={{
                  backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : 'var(--bg-card-solid)',
                  borderColor: isDark ? accentBorder : 'var(--border-card)',
                  color: isDark ? '#FFF3DC' : 'var(--text-primary)',
                  boxShadow: isDark ? 'none' : 'var(--shadow-card)',
                }}
              >
                {speakerOn ? <Volume2 size={21} /> : <VolumeX size={21} />}
              </button>

              <button
                type="button"
                onClick={() => setChatOpen((v) => !v)}
                aria-label="Toggle conversation"
                className="jv-focus flex h-[52px] w-[52px] items-center justify-center rounded-full border"
                style={{
                  backgroundColor: chatOpen
                    ? 'rgba(255,193,69,0.2)'
                    : isDark
                      ? 'rgba(255,255,255,0.07)'
                      : 'var(--bg-card-solid)',
                  borderColor: chatOpen ? accentGold : isDark ? accentBorder : 'var(--border-card)',
                  color: isDark ? '#FFF3DC' : 'var(--text-primary)',
                  boxShadow: isDark ? 'none' : 'var(--shadow-card)',
                }}
              >
                <MessageSquare size={21} />
              </button>

              <button
                type="button"
                onClick={handleEnd}
                aria-label="End live voice"
                className="jv-focus flex h-[52px] items-center gap-2 rounded-full border-0 px-6 text-[14px] font-extrabold text-white"
                style={{
                  backgroundColor: '#D93A2F',
                  boxShadow: '0 6px 18px rgba(217,58,47,0.4)',
                }}
              >
                <X size={19} /> End
              </button>
            </>
          )}
        </div>
      </main>

      {/* Mobile Backdrop for Live Conversation Drawer */}
      <div
        ref={setLiveBackdropNode}
        data-open={chatOpen}
        onClick={() => setChatOpen(false)}
        aria-hidden="true"
        className={`jv-slide-backdrop fixed inset-0 z-30 bg-black/45 backdrop-blur-[2px] sm:hidden ${
          chatOpen ? 'visible opacity-100 pointer-events-auto' : 'invisible opacity-0 pointer-events-none'
        }`}
      />

      {/* Slide-out Live Conversation Drawer (smooth mobile slide-over + desktop width transition) */}
      <aside
        ref={setLiveAsideNode}
        data-open={chatOpen}
        aria-label="Conversation"
        aria-hidden={!chatOpen}
        inert={!chatOpen ? true : undefined}
        onTouchStart={(e) => {
          if (typeof window !== 'undefined' && window.innerWidth >= 640) return;
          const t = e.touches[0];
          if (t) liveTouchRef.current = { x: t.clientX, y: t.clientY, active: false, lastDx: 0 };
        }}
        onTouchMove={(e) => {
          const st = liveTouchRef.current;
          if (!st || !chatOpen) return;
          const t = e.touches[0];
          if (!t) return;
          const dx = t.clientX - st.x;
          const dy = t.clientY - st.y;
          if (!st.active) {
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
            if (Math.abs(dx) > Math.abs(dy) * 1.15 && dx > 0) {
              st.active = true;
              if (liveAsideRef.current) {
                liveAsideRef.current.style.transition = 'none';
                liveAsideRef.current.style.visibility = 'visible';
              }
              if (liveBackdropRef.current) {
                liveBackdropRef.current.style.transition = 'none';
                liveBackdropRef.current.style.visibility = 'visible';
              }
            } else {
              liveTouchRef.current = null;
              return;
            }
          }
          const clamped = Math.max(0, dx);
          st.lastDx = clamped;
          if (liveAsideRef.current) {
            liveAsideRef.current.style.transform = `translate3d(${clamped}px, 0, 0)`;
          }
          if (liveBackdropRef.current) {
            const w = liveAsideRef.current?.offsetWidth || 340;
            liveBackdropRef.current.style.opacity = String(Math.max(0, 1 - clamped / w));
          }
        }}
        onTouchEnd={() => {
          const st = liveTouchRef.current;
          liveTouchRef.current = null;
          if (!st || !st.active) return;
          if (liveAsideRef.current) {
            liveAsideRef.current.style.transition = '';
            liveAsideRef.current.style.transform = '';
            liveAsideRef.current.style.visibility = '';
          }
          if (liveBackdropRef.current) {
            liveBackdropRef.current.style.transition = '';
            liveBackdropRef.current.style.opacity = '';
            liveBackdropRef.current.style.visibility = '';
          }
          if (st.lastDx > 52) {
            setChatOpen(false);
          }
        }}
        onTouchCancel={() => {
          liveTouchRef.current = null;
          if (liveAsideRef.current) {
            liveAsideRef.current.style.transition = '';
            liveAsideRef.current.style.transform = '';
            liveAsideRef.current.style.visibility = '';
          }
          if (liveBackdropRef.current) {
            liveBackdropRef.current.style.transition = '';
            liveBackdropRef.current.style.opacity = '';
            liveBackdropRef.current.style.visibility = '';
          }
        }}
        className={`jv-slide-drawer fixed inset-y-0 right-0 z-40 flex w-[88vw] max-w-[380px] shrink-0 touch-pan-y flex-col overflow-hidden rounded-l-[28px] border-y border-l pt-[env(safe-area-inset-top)] will-change-transform sm:static sm:z-auto sm:my-2 sm:translate-x-0 sm:rounded-[22px] sm:pt-0 sm:transition-[width,margin,opacity] sm:duration-[260ms] sm:ease-[cubic-bezier(0.22,1,0.36,1)] ${
          chatOpen
            ? 'visible translate-x-0 pointer-events-auto sm:mr-2 sm:w-[340px] sm:border sm:opacity-100 md:w-[380px]'
            : 'invisible translate-x-full pointer-events-none border-transparent sm:mr-0 sm:w-0 sm:border-0 sm:opacity-0'
        }`}
        style={{
          backgroundColor: isDark ? (isHania ? '#0B0609' : '#090705') : 'var(--bg-card-solid)',
          borderColor: isDark ? '#261A10' : 'var(--border-card)',
          boxShadow: isDark ? '0 12px 36px rgba(0,0,0,0.6)' : 'var(--shadow-panel)',
        }}
      >
        <div className="flex h-full min-h-0 w-full flex-col sm:w-[340px] md:w-[380px]">
          <div
            className="flex h-[52px] shrink-0 items-center justify-between border-b px-4"
            style={{ borderColor: isDark ? '#261A10' : 'var(--border-soft)' }}
          >
            <div className="flex items-center gap-2.5">
              <span
                className={`text-[14px] font-extrabold ${
                  isDark ? 'text-[#FFF3DC]' : 'text-[var(--text-primary)]'
                }`}
              >
                Conversation
              </span>
              {conn === 'live' && (
                <span className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#4CD08A]">
                  <span className="pulse-soft h-1.5 w-1.5 rounded-full bg-[#4CD08A]" />
                  Live
                </span>
              )}
            </div>
            <button
              type="button"
              tabIndex={chatOpen ? 0 : -1}
              onClick={() => setChatOpen(false)}
              aria-label="Close conversation panel"
              className={`jv-focus flex h-11 w-11 items-center justify-center rounded-full border-0 bg-transparent sm:h-8 sm:w-8 ${
                isDark ? 'text-[#FFF3DC] hover:bg-white/10' : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4">
            {items.map((item) => {
              if (item.role === 'sys') {
                return (
                  <div
                    key={item.id}
                    className={`flex items-center gap-2.5 text-[11.5px] font-bold ${
                      isDark ? 'text-[#A89378]' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    <span
                      className="h-px flex-1"
                      style={{ backgroundColor: isDark ? '#261A10' : 'var(--border-soft)' }}
                    />
                    {item.text}
                    <span
                      className="h-px flex-1"
                      style={{ backgroundColor: isDark ? '#261A10' : 'var(--border-soft)' }}
                    />
                  </div>
                );
              }
              if (item.role === 'user') {
                return (
                  <div key={item.id} className="jv-msg-enter-user ml-auto max-w-[86%]">
                    <div
                      className={`rounded-[16px_16px_4px_16px] border px-3.5 py-2.5 text-[13.5px] leading-relaxed font-semibold ${
                        isDark
                          ? 'border-[#4D3014] bg-[#221509] text-[#FFF3DC]'
                          : 'border-[var(--border-soft)] bg-[var(--bg-active)] text-[var(--text-primary)]'
                      }`}
                    >
                      {item.text}
                    </div>
                    <div
                      className={`mt-1 flex items-center justify-end gap-1 text-[11px] font-bold ${
                        isDark ? 'text-[#A89378]' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {item.via === 'typed' ? <Keyboard size={11} /> : <Mic size={11} />}
                      {item.via === 'typed' ? 'Typed' : 'Voice'}
                    </div>
                  </div>
                );
              }
              return (
                <div key={item.id} className="jv-msg-enter-assistant flex items-start gap-2.5">
                  <div className="mt-0.5 shrink-0">
                    <MiniOrbDot assistant={item.assistantId ?? activeAssistant} size={22} />
                  </div>
                  <div className="max-w-[86%]">
                    <div
                      className={`text-[13.5px] leading-relaxed font-medium ${
                        isDark ? 'text-[#F5E6D6]' : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {item.text || '…'}
                    </div>
                    <div
                      className={`mt-1 flex items-center gap-1 text-[11px] font-bold ${
                        isDark ? 'text-[#A89378]' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      <Mic size={11} /> Voice ·{' '}
                      {resolveAssistantDisplayName(item.assistantId ?? activeAssistant, settings)}
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={transcriptEndRef} />
          </div>

          <div className="shrink-0 p-3.5 pt-1 pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-3.5">
            <div
              className={`px-1 pb-2 text-[11.5px] font-semibold ${
                isDark ? 'text-[#A89378]' : 'text-[var(--text-muted)]'
              }`}
            >
              Speak or type. Replies speak aloud on the hologram.
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendText();
              }}
              className={`flex items-center gap-2 rounded-[18px] border-[1.5px] py-2 pr-2 pl-3.5 ${
                isDark
                  ? 'border-[#3F2914] bg-[#140E08]'
                  : 'border-[var(--border-card)] bg-[var(--bg-card)]'
              }`}
            >
              <input
                tabIndex={chatOpen ? 0 : -1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onFocus={() => setTranscriptFocused(true)}
                onBlur={() => setTranscriptFocused(false)}
                placeholder={`Ask ${assistantDisplayName}`}
                className={`h-8 min-w-0 flex-1 border-0 bg-transparent text-[13.5px] outline-none ${
                  isDark ? 'text-[#FFF3DC]' : 'text-[var(--text-primary)]'
                }`}
              />
              <button
                type="submit"
                tabIndex={chatOpen ? 0 : -1}
                disabled={!draft.trim()}
                aria-label="Send message"
                className="jv-focus flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-0 text-[#120A03]"
                style={{ backgroundColor: accentGold }}
              >
                <ArrowUp size={16} strokeWidth={2.5} />
              </button>
            </form>
          </div>
        </div>
      </aside>
    </div>
  );
};
