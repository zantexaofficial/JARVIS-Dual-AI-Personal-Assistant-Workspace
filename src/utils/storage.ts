import type {
  AppDataSnapshot,
  AppSettings,
  AssistantId,
  Conversation,
  MemoryItem,
  Project,
  ThemeMode,
  UserProfile,
} from '../types.ts';
import { DEFAULT_SETTINGS, normalizeSettings } from './settings.ts';

export const STORAGE_KEY = 'jarvis_dual_assistant_state_v1';
export const THEME_PREF_KEY = 'jv_theme_pref';
const WORKSPACE_CACHE_PREFIX = 'jv_workspace_cache_v1_';

export interface PersistedState {
  version: number;
  activeAssistant: AssistantId;
  conversations: Conversation[];
  memories: MemoryItem[];
  projects: Project[];
  settings: AppSettings;
}

export interface CachedWorkspaceSnapshot {
  version: number;
  uid: string;
  savedAt: string;
  profile: UserProfile;
  state: PersistedState;
}

export function loadThemePreference(): ThemeMode | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(THEME_PREF_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
    return null;
  } catch {
    return null;
  }
}

export function saveThemePreference(theme: ThemeMode): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(THEME_PREF_KEY, theme);
  } catch {
    // Ignore storage errors
  }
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

export function parseCachedWorkspaceSnapshot(
  rawJson: string | null,
  expectedUid: string,
): CachedWorkspaceSnapshot | null {
  if (!rawJson || !expectedUid) return null;
  try {
    const parsed = JSON.parse(rawJson) as Partial<CachedWorkspaceSnapshot>;
    if (!parsed || typeof parsed !== 'object' || parsed.uid !== expectedUid) return null;
    if (!parsed.profile || typeof parsed.profile !== 'object' || !parsed.state) return null;
    const state = parsed.state;
    return {
      version: 1,
      uid: expectedUid,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
      profile: {
        ...parsed.profile,
        uid: expectedUid,
        settings: normalizeSettings(parsed.profile.settings ?? state.settings ?? DEFAULT_SETTINGS),
      },
      state: {
        version: 1,
        activeAssistant: state.activeAssistant === 'hania' ? 'hania' : 'jarvis',
        conversations: Array.isArray(state.conversations) ? state.conversations : [],
        memories: Array.isArray(state.memories) ? state.memories : [],
        projects: Array.isArray(state.projects) ? state.projects : [],
        settings: normalizeSettings(state.settings ?? parsed.profile.settings ?? DEFAULT_SETTINGS),
      },
    };
  } catch {
    return null;
  }
}

export function loadCachedWorkspaceSnapshot(uid: string): CachedWorkspaceSnapshot | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage || !uid) return null;
    return parseCachedWorkspaceSnapshot(
      window.localStorage.getItem(`${WORKSPACE_CACHE_PREFIX}${uid}`),
      uid,
    );
  } catch {
    return null;
  }
}

export function saveCachedWorkspaceSnapshot(
  uid: string,
  profile: UserProfile,
  state: PersistedState,
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage || !uid) return;
    const savedAt = new Date().toISOString();
    const tiers: Array<{ convs: number; msgs: number }> = [
      { convs: 200, msgs: 80 },
      { convs: 120, msgs: 50 },
      { convs: 60, msgs: 25 },
      { convs: 20, msgs: 10 },
    ];
    for (const tier of tiers) {
      const compactConversations: Conversation[] = state.conversations.slice(0, tier.convs).map((c) => ({
        ...c,
        messages: c.messages.slice(-tier.msgs).map((m) =>
          m.attachments && m.attachments.length > 0
            ? {
                ...m,
                attachments: m.attachments.map(({ dataUrl: _dataUrl, ...rest }) => rest),
              }
            : m,
        ),
      }));
      const payload: CachedWorkspaceSnapshot = {
        version: 1,
        uid,
        savedAt,
        profile,
        state: {
          ...state,
          conversations: compactConversations,
          memories: state.memories.slice(0, 150),
          projects: state.projects.slice(0, 60),
        },
      };
      try {
        window.localStorage.setItem(`${WORKSPACE_CACHE_PREFIX}${uid}`, JSON.stringify(payload));
        return;
      } catch {
        // Retry with smaller cache tier when browser localStorage quota is tight.
      }
    }
  } catch {
    // Ignore quota errors gracefully
  }
}

export function clearCachedWorkspaceSnapshot(uid?: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (uid) {
      window.localStorage.removeItem(`${WORKSPACE_CACHE_PREFIX}${uid}`);
      return;
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(WORKSPACE_CACHE_PREFIX)) keysToRemove.push(k);
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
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

const PENDING_DELETED_CONVS_PREFIX = 'jv_pending_del_convs_';

export function loadPendingDeletedConvIds(uid: string): Set<string> {
  try {
    if (typeof window === 'undefined' || !window.localStorage || !uid) return new Set();
    const raw = window.localStorage.getItem(`${PENDING_DELETED_CONVS_PREFIX}${uid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0));
  } catch {
    return new Set();
  }
}

export function savePendingDeletedConvIds(uid: string, ids: ReadonlySet<string>): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage || !uid) return;
    if (ids.size === 0) {
      window.localStorage.removeItem(`${PENDING_DELETED_CONVS_PREFIX}${uid}`);
      return;
    }
    window.localStorage.setItem(
      `${PENDING_DELETED_CONVS_PREFIX}${uid}`,
      JSON.stringify(Array.from(ids)),
    );
  } catch {
    // Ignore storage errors gracefully
  }
}

export function clearPendingDeletedConvIds(uid?: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (uid) {
      window.localStorage.removeItem(`${PENDING_DELETED_CONVS_PREFIX}${uid}`);
      return;
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(PENDING_DELETED_CONVS_PREFIX)) keysToRemove.push(k);
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore storage errors
  }
}
