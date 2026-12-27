import type { AppSettings, AssistantAccessMode, ThemeMode } from '../types.ts';

export const DEFAULT_SETTINGS: AppSettings = {
  general: {
    language: 'English',
    startupScreen: 'home',
    notifications: true,
    soundEffectsEnabled: true,
    soundVolume: 0.85,
    addressMeAs: '',
    quietHours: '10 pm to 7 am',
    dailyBriefing: true,
    briefingTime: '8:00 am',
    includeTasks: true,
    proactiveSuggestions: true,
  },
  appearance: {
    theme: 'light',
    density: 'compact',
    reduceMotion: false,
    winterTheme: true,
  },
  ai: {
    defaultAssistant: 'jarvis',
    assistantAccess: 'both',
    jarvisName: 'JARVIS',
    haniaName: 'HANIA',
    responseStyle: 'direct',
    replyLanguage: 'Match my language',
    askBeforeRiskyActions: true,
    showAgentActivity: true,
    memoryEnabled: true,
    useMemoryInReplies: true,
    webSearchEnabled: false,
    codeRunnerEnabled: true,
  },
  voice: {
    jarvisVoice: 'Charon',
    haniaVoice: 'Kore',
    speechSpeed: 1.0,
    volume: 0.9,
    voiceOutputEnabled: true,
    listeningLanguage: 'Auto-detect',
    preferredMicLabel: 'Default microphone',
    preferredSpeakerLabel: 'Default speakers',
    approveByVoice: false,
    allowWhileLocked: false,
  },
};

function sanitizeAssistantName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().slice(0, 24);
  return cleaned || fallback;
}

export function normalizeSettings(raw: Partial<AppSettings> | null | undefined): AppSettings {
  if (!raw || typeof raw !== 'object') return DEFAULT_SETTINGS;
  const themeVal = raw.appearance?.theme;
  const theme: ThemeMode =
    themeVal === 'dark' || themeVal === 'system' || themeVal === 'light' ? themeVal : 'light';
  const speed = Number(raw.voice?.speechSpeed);
  const vol = Number(raw.voice?.volume);
  const rawAccess = raw.ai?.assistantAccess;
  const assistantAccess: AssistantAccessMode =
    rawAccess === 'jarvis-only' || rawAccess === 'hania-only' || rawAccess === 'both'
      ? rawAccess
      : 'both';
  const defaultAssistant =
    assistantAccess === 'jarvis-only'
      ? 'jarvis'
      : assistantAccess === 'hania-only'
        ? 'hania'
        : raw.ai?.defaultAssistant === 'hania'
          ? 'hania'
          : 'jarvis';

  const soundVol = Number(raw.general?.soundVolume);

  return {
    general: {
      ...DEFAULT_SETTINGS.general,
      ...(raw.general ?? {}),
      soundEffectsEnabled: raw.general?.soundEffectsEnabled !== false,
      soundVolume: Number.isFinite(soundVol) ? Math.min(1, Math.max(0, soundVol)) : 0.85,
    },
    appearance: {
      ...DEFAULT_SETTINGS.appearance,
      ...(raw.appearance ?? {}),
      theme,
      winterTheme: raw.appearance?.winterTheme !== false,
    },
    ai: {
      ...DEFAULT_SETTINGS.ai,
      ...(raw.ai ?? {}),
      defaultAssistant,
      assistantAccess,
      jarvisName: sanitizeAssistantName(raw.ai?.jarvisName, DEFAULT_SETTINGS.ai.jarvisName),
      haniaName: sanitizeAssistantName(raw.ai?.haniaName, DEFAULT_SETTINGS.ai.haniaName),
    },
    voice: {
      ...DEFAULT_SETTINGS.voice,
      ...(raw.voice ?? {}),
      speechSpeed: Number.isFinite(speed) ? Math.min(1.5, Math.max(0.75, speed)) : 1.0,
      volume: Number.isFinite(vol) ? Math.min(1, Math.max(0, vol)) : 0.9,
      voiceOutputEnabled: raw.voice?.voiceOutputEnabled !== false,
    },
  };
}

export function resolveEffectiveTheme(theme: ThemeMode, systemPrefersDark: boolean): 'light' | 'dark' {
  if (theme === 'system') return systemPrefersDark ? 'dark' : 'light';
  return theme;
}

export function countChangedSettingsFields(a: AppSettings, b: AppSettings): number {
  let count = 0;
  for (const section of ['general', 'appearance', 'ai', 'voice'] as const) {
    const secA = a[section] as unknown as Record<string, unknown>;
    const secB = b[section] as unknown as Record<string, unknown>;
    for (const key of Object.keys(secA)) {
      if (secA[key] !== secB[key]) count += 1;
    }
  }
  return count;
}
