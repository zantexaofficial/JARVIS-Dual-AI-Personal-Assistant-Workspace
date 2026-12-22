import type {
  AppDataSnapshot,
  AppSettings,
  AssistantId,
  Conversation,
  MemoryItem,
  Project,
} from '../types.ts';
import { DEFAULT_SETTINGS, normalizeSettings } from './settings.ts';

export const STORAGE_KEY = 'jarvis_dual_assistant_state_v1';

export interface PersistedState {
  version: number;
  activeAssistant: AssistantId;
  conversations: Conversation[];
  memories: MemoryItem[];
  projects: Project[];
  settings: AppSettings;
}

export function loadPersistedState(fallback: PersistedState): PersistedState {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {
      version: 1,
      activeAssistant: parsed.activeAssistant === 'hania' ? 'hania' : 'jarvis',
      conversations: Array.isArray(parsed.conversations)
        ? parsed.conversations
        : fallback.conversations,
      memories: Array.isArray(parsed.memories) ? parsed.memories : fallback.memories,
      projects: Array.isArray(parsed.projects) ? parsed.projects : fallback.projects,
      settings: normalizeSettings(parsed.settings ?? DEFAULT_SETTINGS),
    };
  } catch {
    return fallback;
  }
}

export function savePersistedState(state: PersistedState): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors gracefully
  }
}

export function clearPersistedState(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function buildExportSnapshot(state: PersistedState): AppDataSnapshot {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    activeAssistant: state.activeAssistant,
    conversations: state.conversations,
    memories: state.memories,
    projects: state.projects,
    settings: state.settings,
  };
}

export function parseImportSnapshot(jsonText: string): PersistedState | null {
  try {
    const parsed = JSON.parse(jsonText) as Partial<AppDataSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Array.isArray(parsed.projects) || !Array.isArray(parsed.conversations)) {
      return null;
    }
    return {
      version: 1,
      activeAssistant: parsed.activeAssistant === 'hania' ? 'hania' : 'jarvis',
      conversations: parsed.conversations,
      memories: Array.isArray(parsed.memories) ? parsed.memories : [],
      projects: parsed.projects,
      settings: normalizeSettings(parsed.settings),
    };
  } catch {
    return null;
  }
}
