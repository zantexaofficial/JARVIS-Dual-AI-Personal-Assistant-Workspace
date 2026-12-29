import type { ScreenId } from '../types.ts';

export type PrimaryNavId = 'home' | 'projects' | 'ide' | 'live-voice';

export interface NavItemConfig {
  id: ScreenId;
  label: string;
  shortLabel: string;
}

export const PRIMARY_NAV_ITEMS: NavItemConfig[] = [
  { id: 'home', label: 'Chats', shortLabel: 'Chats' },
  { id: 'projects', label: 'Projects', shortLabel: 'Projects' },
  { id: 'ide', label: 'IDE', shortLabel: 'IDE' },
  { id: 'live-voice', label: 'Live Voice', shortLabel: 'Voice' },
];

export const MOBILE_FOOTER_ITEMS: NavItemConfig[] = [
  { id: 'home', label: 'Chats', shortLabel: 'Chats' },
  { id: 'projects', label: 'Projects', shortLabel: 'Projects' },
  { id: 'ide', label: 'IDE', shortLabel: 'IDE' },
  { id: 'live-voice', label: 'Live Voice', shortLabel: 'Voice' },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings' },
];

export interface SettingsCategoryConfig {
  id: 'general' | 'appearance' | 'assistant' | 'voice' | 'memory' | 'shortcuts' | 'about';
  label: string;
  keywords: string[];
}

export const SETTINGS_CATEGORIES: SettingsCategoryConfig[] = [
  {
    id: 'general',
    label: 'General',
    keywords: ['name', 'address', 'language', 'startup', 'notifications', 'briefing', 'profile'],
  },
  {
    id: 'appearance',
    label: 'Appearance',
    keywords: ['theme', 'dark', 'light', 'cream', 'density', 'motion', 'color'],
  },
  {
    id: 'assistant',
    label: 'AI Preferences',
    keywords: [
      'jarvis',
      'hania',
      'default',
      'style',
      'reply',
      'risky',
      'agent',
      'steps',
      'rename',
      'custom',
      'name',
      'access',
      'only',
      'single',
    ],
  },
  {
    id: 'voice',
    label: 'Voice & Audio',
    keywords: ['mic', 'microphone', 'speaker', 'volume', 'speed', 'tts', 'speech', 'dictation'],
  },
  {
    id: 'memory',
    label: 'Memory',
    keywords: ['remember', 'facts', 'history', 'clear', 'shared', 'context'],
  },
  {
    id: 'shortcuts',
    label: 'Shortcuts',
    keywords: ['keyboard', 'keys', 'hotkey', 'ctrl', 'cmd'],
  },
  {
    id: 'about',
    label: 'Data & Brand',
    keywords: ['export', 'import', 'backup', 'reset', 'version', 'about', 'brand', 'logo'],
  },
];

export function filterSettingsCategories(query: string): SettingsCategoryConfig[] {
  const q = query.trim().toLowerCase();
  if (!q) return SETTINGS_CATEGORIES;
  return SETTINGS_CATEGORIES.filter(
    (cat) =>
      cat.label.toLowerCase().includes(q) ||
      cat.keywords.some((kw) => kw.includes(q)),
  );
}

export interface SettingsSearchItem {
  id: string;
  target: 'account' | SettingsCategoryConfig['id'];
  sectionLabel: string;
  title: string;
  description: string;
  keywords: string[];
}

export const SETTINGS_SEARCH_INDEX: SettingsSearchItem[] = [
  { id: 'acct-profile', target: 'account', sectionLabel: 'Account', title: 'Profile Photo & Nickname', description: 'Change avatar, display name, and sign-in details', keywords: ['photo', 'avatar', 'picture', 'nickname', 'email', 'sign out', 'account'] },
  { id: 'acct-interests', target: 'account', sectionLabel: 'Account', title: 'Your Interests', description: 'View your personalized focus tags', keywords: ['interests', 'tags', 'topics', 'skills', 'profile'] },
  { id: 'gen-name', target: 'general', sectionLabel: 'General', title: 'Display Name & Language', description: 'Greeting name, interface language, startup screen', keywords: ['name', 'address', 'language', 'english', 'urdu', 'startup', 'screen'] },
  { id: 'gen-notif', target: 'general', sectionLabel: 'General', title: 'Notifications & Daily Briefing', description: 'Reminders, sound effects, background push alerts', keywords: ['notifications', 'push', 'reminders', 'sound', 'audio', 'briefing', 'alert', 'bell'] },
  { id: 'app-theme', target: 'appearance', sectionLabel: 'Appearance', title: 'Theme & Winter Snowfall', description: 'Light, Dark, System mode and seasonal snowfall', keywords: ['theme', 'dark', 'light', 'system', 'cream', 'snow', 'snowfall', 'winter'] },
  { id: 'app-density', target: 'appearance', sectionLabel: 'Appearance', title: 'Density & Motion', description: 'Compact or comfortable layout, reduce motion', keywords: ['density', 'compact', 'comfortable', 'motion', 'animation', 'accessibility'] },
  { id: 'ai-persona', target: 'assistant', sectionLabel: 'AI Preferences', title: 'Default Assistant & Naming', description: 'Choose Jarvis, Hania, or Both and customize names', keywords: ['jarvis', 'hania', 'default', 'assistant', 'rename', 'access', 'single', 'both'] },
  { id: 'ai-style', target: 'assistant', sectionLabel: 'AI Preferences', title: 'Response Style & Language', description: 'Tone, verbosity, reply language, and web search', keywords: ['style', 'reply', 'language', 'tone', 'web', 'search', 'code', 'agent', 'risky'] },
  { id: 'voice-tts', target: 'voice', sectionLabel: 'Voice & Audio', title: 'Voice Selection & Speed', description: 'Assistant voices, speech speed, and auto-speak', keywords: ['voice', 'tts', 'speech', 'speed', 'charon', 'kore', 'zephyr', 'speaker'] },
  { id: 'voice-mic', target: 'voice', sectionLabel: 'Voice & Audio', title: 'Microphone & Dictation', description: 'Live voice input and continuous listening options', keywords: ['mic', 'microphone', 'dictation', 'live', 'listen', 'audio', 'volume'] },
  { id: 'mem-toggle', target: 'memory', sectionLabel: 'Memory', title: 'Remember Across Chats', description: 'Save durable facts, preferences, and project context', keywords: ['remember', 'memory', 'facts', 'context', 'shared', 'personal'] },
  { id: 'mem-manage', target: 'memory', sectionLabel: 'Memory', title: 'Manage Saved Memories', description: 'Add, edit, or delete facts and AI notes', keywords: ['edit', 'delete', 'add', 'facts', 'notes', 'clear', 'history', 'memory'] },
  { id: 'key-shortcuts', target: 'shortcuts', sectionLabel: 'Shortcuts', title: 'Keyboard Shortcuts', description: 'Ctrl+K search, Ctrl+B sidebar, panel toggles', keywords: ['keyboard', 'shortcut', 'hotkey', 'ctrl', 'cmd', 'keys'] },
  { id: 'data-backup', target: 'about', sectionLabel: 'Data & Brand', title: 'Export & Restore Backup', description: 'Download JSON backup, import data, or reset workspace', keywords: ['export', 'import', 'backup', 'json', 'restore', 'reset', 'data'] },
  { id: 'data-brand', target: 'about', sectionLabel: 'Data & Brand', title: 'Brand Kit & App Info', description: 'Icons, identity, and version details', keywords: ['brand', 'logo', 'about', 'version', 'info'] },
];

export function searchSettingsItems(query: string): SettingsSearchItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return SETTINGS_SEARCH_INDEX.filter(
    (item) =>
      item.title.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.sectionLabel.toLowerCase().includes(q) ||
      item.keywords.some((kw) => kw.includes(q)),
  );
}

export function shouldHideMobileFooter(state: {
  screen: ScreenId;
  settingsOpen: boolean;
  isInputFocused: boolean;
  draftText: string;
  isDictating: boolean;
  isKeyboardOpen?: boolean;
}): boolean {
  if (state.settingsOpen) return false;
  if (state.screen !== 'home' && state.screen !== 'ide' && state.screen !== 'live-voice') {
    return false;
  }
  return Boolean(
    state.isInputFocused ||
      state.draftText.trim().length > 0 ||
      state.isDictating ||
      state.isKeyboardOpen,
  );
}

export function getActiveComposerToolCount(ai: {
  webSearchEnabled: boolean;
  useMemoryInReplies: boolean;
  codeRunnerEnabled: boolean;
}): number {
  let count = 0;
  if (ai.webSearchEnabled) count += 1;
  if (ai.useMemoryInReplies) count += 1;
  if (ai.codeRunnerEnabled) count += 1;
  return count;
}

export interface DrawerDragTargets {
  aside: HTMLElement | null;
  backdrop: HTMLElement | null;
}

export type SwipeDrawerAction = 'open-left' | 'close-left' | 'open-right' | 'close-right' | null;

export function resolveHorizontalSwipeAction(input: {
  startX: number;
  deltaX: number;
  deltaY: number;
  viewportWidth: number;
  leftOpen: boolean;
  rightOpen: boolean;
  hasRightPanel: boolean;
}): SwipeDrawerAction {
  const { startX, deltaX, deltaY, viewportWidth, leftOpen, rightOpen, hasRightPanel } = input;
  const absX = Math.abs(deltaX);
  const absY = Math.abs(deltaY);

  if (absX < 52 || absX < absY * 1.3) return null;

  // Closing an already open drawer works from anywhere on its surface/backdrop
  if (leftOpen && deltaX < -52) return 'close-left';
  if (rightOpen && deltaX > 52) return 'close-right';

  // Opening drawers via touch edge/thumb swipe when closed
  if (!leftOpen && !rightOpen) {
    if (deltaX > 52 && startX <= Math.min(84, viewportWidth * 0.24)) {
      return 'open-left';
    }
    if (hasRightPanel && deltaX < -52 && startX >= viewportWidth - Math.min(84, viewportWidth * 0.24)) {
      return 'open-right';
    }
  }

  return null;
}

export const LONG_PRESS_DURATION_MS = 500;
export const LONG_PRESS_MOVE_TOLERANCE_PX = 10;

export function getInitialSidebarState(viewportWidth: number): {
  leftOpen: boolean;
  rightOpen: boolean;
} {
  return {
    leftOpen: viewportWidth >= 1024,
    rightOpen: false,
  };
}

export function shouldCancelLongPress(
  start: { x: number; y: number },
  current: { x: number; y: number },
  tolerancePx: number = LONG_PRESS_MOVE_TOLERANCE_PX,
): boolean {
  return Math.hypot(current.x - start.x, current.y - start.y) > tolerancePx;
}

export function replaceUserMessageAndTruncate<
  T extends { id: string; role: string; content: string; timestamp?: string },
>(
  messages: T[],
  msgId: string,
  newContent: string,
): { updatedMessages: T[]; targetMessage: T } | null {
  const idx = messages.findIndex((m) => m.id === msgId && m.role === 'user');
  if (idx === -1) return null;
  const trimmed = newContent.trim();
  if (!trimmed) return null;
  const updatedMsg: T = {
    ...messages[idx],
    content: trimmed,
  };
  return {
    updatedMessages: [...messages.slice(0, idx), updatedMsg],
    targetMessage: updatedMsg,
  };
}

export function formatConversationShareText(conv: {
  title: string;
  messages: Array<{ role: string; content: string }>;
}): string {
  const header = conv.title.trim() || 'Conversation';
  const snippet = conv.messages
    .slice(-6)
    .map((m) => {
      const who = m.role === 'user' ? 'You' : 'Assistant';
      const body = m.content.trim().slice(0, 260);
      return body ? `${who}: ${body}` : '';
    })
    .filter(Boolean)
    .join('\n\n');
  return snippet ? `${header}\n\n${snippet}` : header;
}

export function formatChatRelativeTime(iso: string, nowMs: number = Date.now()): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function formatChatLocalTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const AUTO_SCROLL_BOTTOM_THRESHOLD_PX = 80;

export function getDistanceFromBottom(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
): number {
  return Math.max(0, scrollHeight - clientHeight - scrollTop);
}

export function isWithinBottomThreshold(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  thresholdPx: number = AUTO_SCROLL_BOTTOM_THRESHOLD_PX,
): boolean {
  return getDistanceFromBottom(scrollTop, clientHeight, scrollHeight) <= thresholdPx;
}

export function sortConversationsByUpdatedAt<T extends { updatedAt: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const bt = new Date(b.updatedAt).getTime();
    const at = new Date(a.updatedAt).getTime();
    return (Number.isNaN(bt) ? 0 : bt) - (Number.isNaN(at) ? 0 : at);
  });
}
