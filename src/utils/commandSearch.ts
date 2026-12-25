import type { ChatAttachment, Conversation, Project } from '../types.ts';
import { classifyFileAttachment } from './fileTypes.ts';
import { formatReminderLabel } from './sounds.ts';

export type CommandSearchTab =
  | 'all'
  | 'artifacts'
  | 'sessions'
  | 'code'
  | 'projects'
  | 'scheduled';

export const COMMAND_SEARCH_TABS: Array<{ id: CommandSearchTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'artifacts', label: 'Artifacts' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'code', label: 'Code' },
  { id: 'projects', label: 'Projects' },
  { id: 'scheduled', label: 'Scheduled' },
];

export type CommandSearchItemKind =
  | 'session'
  | 'project'
  | 'artifact'
  | 'code'
  | 'scheduled'
  | 'action';

export type CommandSearchSection = 'attention' | 'recent' | 'actions';

export type CommandActionId = 'new-session' | 'open-projects' | 'open-live-voice' | 'open-settings';

export interface CommandSearchItem {
  id: string;
  kind: CommandSearchItemKind;
  section: CommandSearchSection;
  title: string;
  meta?: string;
  badgeColor?: string;
  searchText: string;
  updatedAt: number;
  pinned?: boolean;
  needsAttention?: boolean;
  convId?: string;
  projectId?: string;
  filePath?: string;
  taskId?: string;
  attachment?: ChatAttachment;
  actionId?: CommandActionId;
}

export interface CommandSearchGrouped {
  attention: CommandSearchItem[];
  recents: CommandSearchItem[];
  actions: CommandSearchItem[];
  flat: CommandSearchItem[];
}

export function cycleCommandSearchTab(
  current: CommandSearchTab,
  direction: -1 | 1,
): CommandSearchTab {
  const idx = COMMAND_SEARCH_TABS.findIndex((t) => t.id === current);
  const safeIdx = idx === -1 ? 0 : idx;
  const next = (safeIdx + direction + COMMAND_SEARCH_TABS.length) % COMMAND_SEARCH_TABS.length;
  return COMMAND_SEARCH_TABS[next].id;
}

function safeTime(iso?: string): number {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function getArtifactMetaLabel(att: ChatAttachment): { meta: string; color: string } {
  const visual = classifyFileAttachment(att.name, att.mimeType);
  switch (visual.category) {
    case 'document':
      return { meta: 'Docs', color: '#2563EB' };
    case 'pdf':
      return { meta: 'PDF', color: '#DC2626' };
    case 'presentation':
      return { meta: 'Slides', color: '#EA580C' };
    case 'spreadsheet':
      return { meta: 'Sheets', color: '#059669' };
    case 'html':
      return { meta: 'HTML', color: '#EA580C' };
    case 'image':
      return { meta: 'Image', color: '#7C3AED' };
    case 'audio':
      return { meta: 'Audio', color: '#0891B2' };
    case 'video':
      return { meta: 'Video', color: '#DB2777' };
    case 'code':
    case 'data':
      return { meta: visual.ext ? visual.ext.toUpperCase() : 'Code', color: visual.accentHex };
    default:
      return { meta: visual.ext ? visual.ext.toUpperCase() : 'File', color: visual.accentHex };
  }
}

export interface BuildCommandSearchInput {
  conversations: Conversation[];
  projects: Project[];
  query: string;
  tab: CommandSearchTab;
  filterPinnedOnly?: boolean;
  nowMs?: number;
}

export function buildCommandSearchResults(input: BuildCommandSearchInput): CommandSearchGrouped {
  const { conversations, projects, tab, filterPinnedOnly = false, nowMs = Date.now() } = input;
  const q = input.query.trim().toLowerCase();

  const matchesQuery = (item: CommandSearchItem) => {
    if (filterPinnedOnly && item.kind !== 'action' && !item.pinned && !item.needsAttention) {
      return false;
    }
    if (!q) return true;
    return item.searchText.includes(q);
  };

  const candidates: CommandSearchItem[] = [];

  // 1. Sessions (non-archived conversations)
  if (tab === 'all' || tab === 'sessions') {
    for (const conv of conversations) {
      if (conv.archived) continue;
      const hasOpenReminder = conv.tasks.some(
        (t) => !t.done && Boolean(t.dueAt) && safeTime(t.dueAt) <= nowMs + 24 * 60 * 60 * 1000,
      );
      const needsAttention = conv.pinned || hasOpenReminder;
      const lastMsg = conv.messages[conv.messages.length - 1]?.content || '';
      const messageText = conv.messages.map((m) => m.content).join(' ');
      candidates.push({
        id: `session:${conv.id}`,
        kind: 'session',
        section: needsAttention ? 'attention' : 'recent',
        title: conv.title || 'New conversation',
        meta: q && lastMsg ? lastMsg.slice(0, 48) : undefined,
        searchText: `${conv.title} ${messageText}`.toLowerCase(),
        updatedAt: safeTime(conv.updatedAt || conv.createdAt),
        pinned: conv.pinned,
        needsAttention,
        convId: conv.id,
      });
    }
  }

  // 2. Projects
  if (tab === 'all' || tab === 'projects') {
    for (const proj of projects) {
      const needsAttention = Boolean(proj.agentPending && proj.agentPending > 0);
      candidates.push({
        id: `project:${proj.id}`,
        kind: 'project',
        section: needsAttention ? 'attention' : 'recent',
        title: proj.name,
        meta: tab === 'projects' && proj.stack.length > 0 ? proj.stack.slice(0, 2).join(', ') : undefined,
        searchText: `${proj.name} ${proj.description} ${proj.stack.join(' ')}`.toLowerCase(),
        updatedAt: safeTime(proj.updatedAt || proj.createdAt),
        needsAttention,
        projectId: proj.id,
      });
    }
  }

  // 3. Artifacts (chat attachments & docs)
  if (tab === 'all' || tab === 'artifacts') {
    for (const conv of conversations) {
      if (conv.archived) continue;
      for (const msg of conv.messages) {
        if (!msg.attachments?.length) continue;
        for (const att of msg.attachments) {
          const { meta, color } = getArtifactMetaLabel(att);
          candidates.push({
            id: `artifact:${conv.id}:${msg.id}:${att.id}`,
            kind: 'artifact',
            section: 'recent',
            title: att.name,
            meta,
            badgeColor: color,
            searchText: `${att.name} ${att.mimeType} ${meta} ${conv.title}`.toLowerCase(),
            updatedAt: safeTime(msg.timestamp || conv.updatedAt),
            convId: conv.id,
            attachment: att,
          });
        }
      }
    }
  }

  // 4. Code files inside projects
  if (tab === 'code' || (tab === 'all' && q.length > 0)) {
    for (const proj of projects) {
      for (const file of proj.files) {
        if (file.type !== 'file') continue;
        candidates.push({
          id: `code:${proj.id}:${file.path}`,
          kind: 'code',
          section: 'recent',
          title: file.name,
          meta: proj.name,
          badgeColor: '#2563EB',
          searchText: `${file.name} ${file.path} ${proj.name} ${file.language || ''}`.toLowerCase(),
          updatedAt: safeTime(file.updatedAt || proj.updatedAt),
          projectId: proj.id,
          filePath: file.path,
        });
      }
    }
  }

  // 5. Scheduled tasks / reminders
  if (tab === 'scheduled' || (tab === 'all' && q.length > 0)) {
    for (const conv of conversations) {
      if (conv.archived) continue;
      for (const task of conv.tasks) {
        if (!task.dueAt) continue;
        const dueMs = safeTime(task.dueAt);
        const overdueOrSoon = !task.done && dueMs > 0 && dueMs <= nowMs + 24 * 60 * 60 * 1000;
        const dueLabel = formatReminderLabel(task.dueAt);
        candidates.push({
          id: `scheduled:${conv.id}:${task.id}`,
          kind: 'scheduled',
          section: overdueOrSoon ? 'attention' : 'recent',
          title: task.text,
          meta: dueLabel || conv.title,
          badgeColor: overdueOrSoon ? '#D97706' : '#64748B',
          searchText: `${task.text} ${conv.title} ${dueLabel}`.toLowerCase(),
          updatedAt: dueMs || safeTime(task.createdAt || conv.updatedAt),
          needsAttention: overdueOrSoon,
          convId: conv.id,
          taskId: task.id,
        });
      }
    }
  }

  const filtered = candidates.filter(matchesQuery).sort((a, b) => b.updatedAt - a.updatedAt);

  // Split into Needs attention & Recents cleanly
  const attentionLimit = q ? 8 : 3;
  const recentLimit = q ? 18 : 7;

  const attention = filtered.filter((item) => item.section === 'attention').slice(0, attentionLimit);
  const recents = filtered.filter((item) => item.section === 'recent').slice(0, recentLimit);

  // Built-in Actions matching reference screenshot
  const baseActions: CommandSearchItem[] = [
    {
      id: 'action:new-session',
      kind: 'action',
      section: 'actions',
      title: 'New session',
      searchText: 'new session chat compose start fresh',
      updatedAt: 0,
      actionId: 'new-session',
    },
  ];
  if (q || tab !== 'all') {
    baseActions.push(
      {
        id: 'action:open-projects',
        kind: 'action',
        section: 'actions',
        title: 'Open Projects',
        searchText: 'open projects workspace ide code',
        updatedAt: 0,
        actionId: 'open-projects',
      },
      {
        id: 'action:open-live-voice',
        kind: 'action',
        section: 'actions',
        title: 'Start Live Voice',
        searchText: 'start live voice call audio speak mic',
        updatedAt: 0,
        actionId: 'open-live-voice',
      },
      {
        id: 'action:open-settings',
        kind: 'action',
        section: 'actions',
        title: 'Open Settings',
        searchText: 'open settings preferences theme voice',
        updatedAt: 0,
        actionId: 'open-settings',
      },
    );
  }

  const actions = baseActions.filter((a) => !q || a.searchText.includes(q) || a.id === 'action:new-session');

  return {
    attention,
    recents,
    actions,
    flat: [...attention, ...recents, ...actions],
  };
}
