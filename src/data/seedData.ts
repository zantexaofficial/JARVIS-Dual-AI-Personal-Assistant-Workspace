import type { Conversation, MemoryItem, Project } from '../types.ts';
import { DEFAULT_SETTINGS } from '../utils/settings.ts';
import type { PersistedState } from '../utils/storage.ts';

export const SEED_MEMORIES: MemoryItem[] = [];

export const SEED_PROJECTS: Project[] = [];

export const SEED_CONVERSATIONS: Conversation[] = [];

export const INITIAL_STATE: PersistedState = {
  version: 1,
  activeAssistant: 'jarvis',
  conversations: SEED_CONVERSATIONS,
  memories: SEED_MEMORIES,
  projects: SEED_PROJECTS,
  settings: DEFAULT_SETTINGS,
};
