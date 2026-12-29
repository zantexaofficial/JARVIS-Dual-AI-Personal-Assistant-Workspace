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
import { formatAssistantLabel, resolveAssistantDisplayName } from '../utils/assistant.ts';
import { MiniOrbDot } from './JarvisLogo.tsx';
import { HologramCanvas } from './HologramCanvas.tsx';
import { Tooltip } from './Tooltip.tsx';
import { VoiceWaveformBar, useRecordingTimer } from './VoiceWaveformBar.tsx';
import { useLiveVoiceSession } from '../utils/useLiveVoiceSession.ts';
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

interface LiveTranscriptItem {
  id: string;
  role: 'sys' | 'user' | 'assistant';
  assistantId?: AssistantId;
  via: 'voice' | 'typed';
  text: string;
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
  const [internalChatOpen, setInternalChatOpen] = useState(false);
  const chatOpen = controlledChatOpen ?? internalChatOpen;
  const setChatOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const value = typeof next === 'function' ? next(chatOpen) : next;
    if (onChatOpenChange) onChatOpenChange(value);
    else setInternalChatOpen(value);
  };
  const [draft, setDraft] = useState('');
  const [transcriptFocused, setTranscriptFocused] = useState(false);
  const [items, setItems] = useState<LiveTranscriptItem[]>([
    {
      id: 'sys_start',
      role: 'sys',
      via: 'voice',
      text: `Live voice · ${resolveAssistantDisplayName(activeAssistant, settings)}`,
    },
  ]);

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
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const streamingReplyIdRef = useRef<string | null>(null);
  const assistantRef = useRef(activeAssistant);
  assistantRef.current = activeAssistant;

  const live = useLiveVoiceSession({
    activeAssistant,
    memories,
    sharedMessages,
    settings,
    onAppendMessage: (role, text, via) => {
      if (role === 'assistant') {
        const streamId = streamingReplyIdRef.current;
        if (streamId) {
          streamingReplyIdRef.current = null;
          setItems((prev) => prev.map((it) => (it.id === streamId ? { ...it, text } : it)));
        } else {
          setItems((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.role === 'assistant' && last.via === 'voice' && via === 'voice') {
              return [...prev.slice(0, -1), { ...last, text: `${last.text} ${text}`.trim() }];
            }
            return [
              ...prev,
              {
                id: `at_${Date.now()}_${Math.random()}`,
                role: 'assistant',
                assistantId: assistantRef.current,
                via,
                text,
              },
            ];
          });
        }
      } else {
        setItems((prev) => [
          ...prev,
          { id: `ut_${Date.now()}_${Math.random()}`, role: 'user', via, text },
        ]);
      }
      onAppendSharedMessage(role, text, via);
    },
    onAssistantDelta: (partialText) => {
      const existingId = streamingReplyIdRef.current;
      if (!existingId) {
        const nextId = `at_stream_${Date.now()}`;
        streamingReplyIdRef.current = nextId;
        setItems((prev) => [
          ...prev,
          {
            id: nextId,
            role: 'assistant',
            assistantId: assistantRef.current,
            via: 'voice',
            text: partialText,
          },
        ]);
        return;
      }
      setItems((prev) =>
        prev.map((it) => (it.id === existingId ? { ...it, text: partialText } : it)),
      );
    },
  });

  const isHania = activeAssistant === 'hania';
  const assistantDisplayName = resolveAssistantDisplayName(activeAssistant, settings);
  const assistantDisplayLabel = formatAssistantLabel(activeAssistant, settings);
  const liveSessionTimer = useRecordingTimer(live.conn === 'live');
  const liveMicLevelRef = useRef(live.micLevel);
  liveMicLevelRef.current = live.micLevel;

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [items.length]);

  useEffect(() => {
    onInputActiveChange?.(transcriptFocused || draft.trim().length > 0);
  }, [transcriptFocused, draft, onInputActiveChange]);

  useEffect(() => {
    return () => {
      onInputActiveChange?.(false);
    };
  }, [onInputActiveChange]);

  useEffect(() => {
    if (live.conn === 'live') {
      setItems((prev) => [
        ...prev,
        {
          id: `sys_${Date.now()}`,
          role: 'sys',
          via: 'voice',
          text: `Connected to ${resolveAssistantDisplayName(assistantRef.current, settings)}`,
        },
      ]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live.conn]);

  const handleEnd = () => {
    live.end();
    setChatOpen(false);
  };

  const handleSendText = async () => {
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    await live.sendText(text);
  };

  const accentGold = isHania ? '#FF8FB1' : '#FFC145';
  const accentGlow = isHania ? 'rgba(255, 143, 177, 0.45)' : 'rgba(255, 166, 48, 0.45)';
  const accentBorder = isHania ? '#59293D' : '#523414';

  const stateLabels = {
    idle: live.conn === 'error' ? 'DISCONNECTED' : 'STANDBY',
    connecting: 'CONNECTING',
    listening: live.muted ? 'MIC MUTED' : 'LISTENING',
    thinking: 'THINKING',
    speaking: live.previewPlaying ? 'VOICE ACTIVE' : 'SPEAKING',
  };

  const isDark = effectiveTheme === 'dark';

  let capMain = `Talk to ${assistantDisplayName}`;
  let capSub = 'Tap Start live voice to speak hands-free, or test hologram visualization.';
  if (live.previewPlaying) {
    capMain = `${assistantDisplayName} vocal waveform active`;
    capSub = 'Real-time frequency and time-domain modulation driving the 3D hologram.';
  } else if (live.conn === 'connecting') {
    capMain = `Connecting to ${assistantDisplayName}…`;
    capSub = 'Opening a live audio session.';
  } else if (live.conn === 'error') {
    capMain = 'Voice session interrupted';
    capSub = live.errorMsg || 'Check microphone permission and try again.';
  } else if (live.orbState === 'thinking') {
    capMain = 'Thinking…';
    capSub = 'Processing your request…';
  } else if (live.orbState === 'speaking') {
    capMain = `${assistantDisplayName} is speaking…`;
    capSub = 'Listen on the 3D hologram or open transcript to view chat.';
  } else if (live.conn === 'live' && live.muted && live.mode === 'listening') {
    capMain = 'Your mic is muted';
    capSub = 'Unmute to speak, or type in the conversation drawer.';
  } else if (live.conn === 'live' && live.mode === 'listening') {
    capMain = live.interimTranscript ? `"${live.interimTranscript}"` : 'Listening to you…';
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
            state={live.orbState}
            micLevel={live.micLevel}
            muted={live.muted}
            inputAnalyserRef={live.inputAnalyserRef}
            outputAnalyserRef={live.outputAnalyserRef}
            pulseNonce={live.holoPulseNonce}
            onClick={live.pulseOrb}
          />
        </div>

        {/* Clean Status & Captions */}
        <div className="mt-1 flex min-h-[76px] max-w-[540px] flex-col items-center gap-1.5 px-6 text-center">
          <div
            className="inline-flex items-center gap-2 text-[11px] font-bold tracking-[0.26em]"
            style={{
              color: live.conn === 'error' ? '#FF8F86' : accentGold,
            }}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                live.conn === 'live' || live.previewPlaying ? 'pulse-soft' : ''
              }`}
              style={{
                backgroundColor:
                  live.previewPlaying || live.conn === 'live'
                    ? '#4CD08A'
                    : live.conn === 'error'
                      ? '#FF8F86'
                      : accentGold,
              }}
            />
            {stateLabels[live.orbState]}
            {live.conn === 'live' && (
              <span
                data-testid="live-stage-timer"
                className="ml-1 rounded-full border px-2 py-0.5 font-mono text-[10.5px] font-semibold tracking-normal tabular-nums"
                style={{
                  borderColor: isDark ? accentBorder : 'var(--border-card)',
                  backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'var(--bg-subtle)',
                  color: isDark ? '#FFF3DC' : 'var(--text-primary)',
                }}
              >
                {liveSessionTimer.formatted}
              </span>
            )}
          </div>
          {(live.conn === 'live' || live.previewPlaying) && (
            <VoiceWaveformBar
              active={live.conn === 'live' || live.previewPlaying}
              assistant={activeAssistant}
              analyserRef={
                live.orbState === 'speaking' ? live.outputAnalyserRef : live.inputAnalyserRef
              }
              fallbackLevelRef={liveMicLevelRef}
              muted={live.muted && live.orbState !== 'speaking'}
              isDark={isDark}
              reduceMotion={settings.appearance.reduceMotion}
              variant="stage"
              className="mt-0.5 h-6 w-36"
              testId="live-stage-waveform"
            />
          )}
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
          {(live.conn === 'idle' || live.conn === 'error') && (
            <>
              <button
                type="button"
                onClick={() => void live.start()}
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

              <Tooltip
                content={live.previewPlaying ? 'Stop voice test' : 'Test live voice visualization'}
                side="top"
              >
                <button
                  type="button"
                  onClick={live.togglePreviewVoice}
                  aria-label={live.previewPlaying ? 'Stop voice hologram test' : 'Test voice hologram'}
                  aria-pressed={live.previewPlaying}
                  className="jv-press jv-focus flex h-13 w-13 items-center justify-center rounded-full border transition-colors"
                  style={{
                    backgroundColor: live.previewPlaying
                      ? isHania
                        ? 'rgba(255, 143, 177, 0.2)'
                        : 'rgba(255, 193, 69, 0.2)'
                      : isDark
                        ? 'rgba(255, 255, 255, 0.06)'
                        : 'var(--bg-card-solid)',
                    borderColor: live.previewPlaying
                      ? accentGold
                      : isDark
                        ? accentBorder
                        : 'var(--border-card)',
                    color: live.previewPlaying
                      ? accentGold
                      : isDark
                        ? '#FFF3DC'
                        : 'var(--text-primary)',
                    boxShadow: isDark ? 'none' : 'var(--shadow-card)',
                  }}
                >
                  <AudioLines size={20} />
                </button>
              </Tooltip>
            </>
          )}

          {live.conn === 'connecting' && (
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

          {live.conn === 'live' && (
            <>
              <Tooltip content={live.muted ? 'Unmute mic' : 'Mute mic'} side="top">
                <button
                  type="button"
                  onClick={live.toggleMute}
                  aria-label={live.muted ? 'Unmute microphone' : 'Mute microphone'}
                  aria-pressed={live.muted}
                  className="jv-focus flex h-[52px] w-[52px] items-center justify-center rounded-full border"
                  style={{
                    backgroundColor: live.muted
                      ? 'rgba(217,58,47,0.22)'
                      : isDark
                        ? 'rgba(255,255,255,0.07)'
                        : 'var(--bg-card-solid)',
                    borderColor: live.muted
                      ? '#D93A2F'
                      : isDark
                        ? accentBorder
                        : 'var(--border-card)',
                    color: live.muted ? '#FF8F86' : isDark ? '#FFF3DC' : 'var(--text-primary)',
                    boxShadow: isDark ? 'none' : 'var(--shadow-card)',
                  }}
                >
                  {live.muted ? <MicOff size={21} /> : <Mic size={21} />}
                </button>
              </Tooltip>

              <Tooltip content={live.speakerOn ? 'Mute speaker' : 'Unmute speaker'} side="top">
                <button
                  type="button"
                  onClick={live.toggleSpeaker}
                  aria-label={live.speakerOn ? 'Mute assistant voice' : 'Unmute assistant voice'}
                  aria-pressed={live.speakerOn}
                  className="jv-focus flex h-[52px] w-[52px] items-center justify-center rounded-full border"
                  style={{
                    backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : 'var(--bg-card-solid)',
                    borderColor: isDark ? accentBorder : 'var(--border-card)',
                    color: isDark ? '#FFF3DC' : 'var(--text-primary)',
                    boxShadow: isDark ? 'none' : 'var(--shadow-card)',
                  }}
                >
                  {live.speakerOn ? <Volume2 size={21} /> : <VolumeX size={21} />}
                </button>
              </Tooltip>

              <Tooltip content={chatOpen ? 'Hide transcript' : 'Show transcript'} side="top">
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
                    borderColor: chatOpen
                      ? accentGold
                      : isDark
                        ? accentBorder
                        : 'var(--border-card)',
                    color: isDark ? '#FFF3DC' : 'var(--text-primary)',
                    boxShadow: isDark ? 'none' : 'var(--shadow-card)',
                  }}
                >
                  <MessageSquare size={21} />
                </button>
              </Tooltip>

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

      {/* Slide-out Live Conversation Drawer */}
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
              {live.conn === 'live' && (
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

          <div className="shrink-0 p-3.5 pt-1 pb-[calc(14px+env(safe-area-inset-bottom))] md:pb-3.5">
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
