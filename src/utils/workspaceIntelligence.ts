import type {
  AppSettings,
  AssistantId,
  ChatAttachment,
  ChatTask,
  Conversation,
  MemoryItem,
  Project,
  TaskRepeat,
} from '../types.ts';
import { deriveMemoryTitle, inferMemorySection, isSafeDurableMemory } from './memory.ts';
import { parseNaturalReminderTime, parseReminderRepeat } from './sounds.ts';

export interface CrossChatTaskItem {
  conversationId: string;
  conversationTitle: string;
  task: ChatTask;
}

export interface SharedFileEntry {
  id: string;
  kind: 'image' | 'file';
  name: string;
  mimeType: string;
  sizeBytes?: number;
  dataUrl?: string;
  textContent?: string;
  conversationId: string;
  conversationTitle: string;
  timestamp: string;
  role: 'user' | 'assistant' | 'system';
}

export interface WorkspaceStats {
  activeConversations: number;
  totalTurns: number;
  activeChatTurns: number;
  activeChatUserTurns: number;
  activeChatAssistantTurns: number;
  activeChatVoiceTurns: number;
  totalSharedFiles: number;
  totalOpenTasks: number;
  totalMemories: number;
}

export interface AiSkillUsageSummary {
  webSearchCount: number;
  memoryCount: number;
  visionCount: number;
  voiceCount: number;
  codeCount: number;
  taskCount: number;
}

/**
 * Resolves the real linked project for a conversation without inventing a mock default.
 * Uses explicit projectId first, or detects exact project name mentions inside real chat turns.
 */
export function resolveLinkedProject(
  conversation: Conversation | undefined,
  projects: Project[],
): Project | null {
  if (!conversation || projects.length === 0) return null;
  if (conversation.projectId) {
    const direct = projects.find((p) => p.id === conversation.projectId);
    if (direct) return direct;
  }
  if (conversation.messages.length === 0) return null;

  const combinedText = conversation.messages
    .map((m) => m.content.toLowerCase())
    .join('\n');

  for (const proj of projects) {
    const slug = proj.name.trim().toLowerCase();
    const spaced = slug.replace(/[-_]+/g, ' ');
    if (slug.length >= 3 && (combinedText.includes(slug) || combinedText.includes(spaced))) {
      return proj;
    }
  }
  return null;
}

/**
 * Computes real conversation & cross-chat workspace metrics with zero placeholder numbers.
 */
export function computeWorkspaceStats(
  conversations: Conversation[],
  activeConv: Conversation | undefined,
  memories: MemoryItem[],
): WorkspaceStats {
  const visible = conversations.filter((c) => !c.archived);
  const activeMsgs = activeConv?.messages ?? [];
  const totalTurns = visible.reduce((sum, c) => sum + c.messages.length, 0);
  const totalOpenTasks = visible.reduce(
    (sum, c) => sum + c.tasks.filter((t) => !t.done).length,
    0,
  );
  const sharedFiles = collectSharedFilesAcrossChats(visible);

  return {
    activeConversations: visible.length,
    totalTurns,
    activeChatTurns: activeMsgs.length,
    activeChatUserTurns: activeMsgs.filter((m) => m.role === 'user').length,
    activeChatAssistantTurns: activeMsgs.filter((m) => m.role === 'assistant').length,
    activeChatVoiceTurns: activeMsgs.filter((m) => m.via === 'voice').length,
    totalSharedFiles: sharedFiles.length,
    totalOpenTasks,
    totalMemories: memories.length,
  };
}

/**
 * Collects all shared photos, camera captures, and attached files across all non-archived chats.
 */
export function collectSharedFilesAcrossChats(conversations: Conversation[]): SharedFileEntry[] {
  const entries: SharedFileEntry[] = [];
  const seenKeys = new Set<string>();

  for (const conv of conversations) {
    if (conv.archived) continue;
    for (const msg of conv.messages) {
      for (const att of msg.attachments ?? []) {
        const key = `${conv.id}:${att.id}:${att.name}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        entries.push({
          id: att.id,
          kind: att.kind,
          name: att.name,
          mimeType: att.mimeType,
          sizeBytes: att.sizeBytes,
          dataUrl: att.dataUrl,
          textContent: att.textContent,
          conversationId: conv.id,
          conversationTitle: conv.title,
          timestamp: msg.timestamp,
          role: msg.role,
        });
      }

      // Backward compatibility for messages created before structured file attachments
      const legacyMatch = msg.content.match(
        /\n\n\[Attached file:\s*([^\]]+)\]\n```(?:\w+)?\n([\s\S]*?)```$/,
      );
      if (legacyMatch) {
        const fileName = legacyMatch[1].trim();
        const alreadyStructured = (msg.attachments ?? []).some(
          (a) => a.kind === 'file' && a.name.trim() === fileName,
        );
        const key = `${conv.id}:legacy:${msg.id}:${fileName}`;
        if (!alreadyStructured && !seenKeys.has(key)) {
          seenKeys.add(key);
          entries.push({
            id: `legacy_${msg.id}`,
            kind: 'file',
            name: fileName,
            mimeType: 'text/plain',
            textContent: legacyMatch[2],
            conversationId: conv.id,
            conversationTitle: conv.title,
            timestamp: msg.timestamp,
            role: msg.role,
          });
        }
      }
    }
  }

  return entries.sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
  );
}

/**
 * Collects all tasks across non-archived conversations ordered newest-chat first.
 */
export function collectTasksAcrossChats(conversations: Conversation[]): CrossChatTaskItem[] {
  const sortedConvs = [...conversations]
    .filter((c) => !c.archived)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  const list: CrossChatTaskItem[] = [];
  for (const conv of sortedConvs) {
    for (const task of conv.tasks) {
      list.push({
        conversationId: conv.id,
        conversationTitle: conv.title,
        task,
      });
    }
  }
  return list;
}

/**
 * Aggregates real AI skill invocations across all conversations.
 */
export function computeAiSkillUsage(conversations: Conversation[]): AiSkillUsageSummary {
  const visible = conversations.filter((c) => !c.archived);
  const summary: AiSkillUsageSummary = {
    webSearchCount: 0,
    memoryCount: 0,
    visionCount: 0,
    voiceCount: 0,
    codeCount: 0,
    taskCount: 0,
  };

  for (const conv of visible) {
    summary.taskCount += conv.tasks.filter((t) => t.source === 'ai').length;
    for (const msg of conv.messages) {
      const skills = msg.skillsUsed ?? [];
      if (skills.includes('web-search')) summary.webSearchCount += 1;
      if (skills.includes('memory')) summary.memoryCount += 1;
      if (skills.includes('vision') || (msg.attachments?.some((a) => a.kind === 'image') ?? false)) {
        summary.visionCount += 1;
      }
      if (skills.includes('voice') || msg.via === 'voice') summary.voiceCount += 1;
      if (skills.includes('code') || (msg.role === 'assistant' && msg.content.includes('```'))) {
        summary.codeCount += 1;
      }
    }
  }
  return summary;
}

/**
 * Computes the list of active AI skills applied for a message turn based on real settings & inputs.
 */
export function deriveTurnSkills(options: {
  settings: AppSettings;
  hasImages: boolean;
  via: 'typed' | 'voice';
  memoryCount: number;
  responseContent?: string;
}): string[] {
  const skills: string[] = [];
  if (options.settings.ai.webSearchEnabled) skills.push('web-search');
  if (options.settings.ai.useMemoryInReplies && options.memoryCount > 0) skills.push('memory');
  if (options.hasImages) skills.push('vision');
  if (options.via === 'voice' || options.settings.voice.voiceOutputEnabled) skills.push('voice');
  if (
    options.settings.ai.codeRunnerEnabled ||
    (options.responseContent && options.responseContent.includes('```'))
  ) {
    skills.push('code');
  }
  return skills;
}

/**
 * Merges newly extracted AI tasks into a conversation task list while avoiding near-duplicate entries.
 */
export function mergeExtractedTasks(
  existing: ChatTask[],
  candidates: Array<{ text: string; meta?: string; dueAt?: string; repeat?: TaskRepeat }>,
  assistantId: AssistantId,
  fallbackSourceText?: string,
  nowMs: number = Date.now(),
): ChatTask[] {
  const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9\s]/g, '');
  const seen = new Set(existing.map((t) => norm(t.text)));
  const additions: ChatTask[] = [];
  const now = new Date(nowMs).toISOString();
  const fallbackDueAt =
    fallbackSourceText && candidates.length === 1
      ? parseNaturalReminderTime(fallbackSourceText, nowMs)
      : undefined;
  const fallbackRepeat =
    fallbackSourceText && candidates.length === 1
      ? parseReminderRepeat(fallbackSourceText)
      : undefined;

  for (const item of candidates) {
    const cleanText = item.text.trim().slice(0, 140);
    if (cleanText.length < 4) continue;
    const key = norm(cleanText);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    let dueAt: string | undefined;
    if (item.dueAt) {
      const d = new Date(item.dueAt);
      if (!Number.isNaN(d.getTime())) {
        dueAt = d.toISOString();
      }
    }
    if (!dueAt) {
      dueAt = parseNaturalReminderTime(cleanText, nowMs) ?? fallbackDueAt;
    }

    const repeat: TaskRepeat | undefined =
      item.repeat && item.repeat !== 'none'
        ? item.repeat
        : parseReminderRepeat(cleanText) ?? fallbackRepeat;

    additions.push({
      id: `task_ai_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      text: cleanText,
      done: false,
      meta: item.meta?.trim() || `Auto · ${assistantId.toUpperCase()}`,
      source: 'ai',
      createdAt: now,
      ...(dueAt ? { dueAt, reminded: false } : {}),
      ...(repeat && repeat !== 'none' ? { repeat } : {}),
    });
  }
  return additions.length > 0 ? [...existing, ...additions] : existing;
}

/**
 * Merges durable AI-extracted memories into the global memory list without duplicates or ephemeral noise.
 */
export function mergeExtractedMemories(
  existing: MemoryItem[],
  candidates: Array<{
    content: string;
    category: MemoryItem['category'];
    title?: string;
    scope?: MemoryItem['scope'];
    ownerPersona?: AssistantId;
    section?: MemoryItem['section'];
  }>,
  sourceAssistant: AssistantId,
): MemoryItem[] {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const seen = new Set(existing.map((m) => `${m.scope || 'shared'}:${norm(m.content)}`));
  const additions: MemoryItem[] = [];
  const now = new Date().toISOString();

  for (const item of candidates) {
    const clean = item.content.trim().replace(/\s+/g, ' ').slice(0, 320);
    if (clean.length < 8 || !isSafeDurableMemory(clean)) continue;
    const scope = item.scope === 'personal' ? 'personal' : 'shared';
    const key = norm(clean);
    const scopedKey = `${scope}:${key}`;
    if (!key || seen.has(scopedKey)) continue;
    if (
      existing.some((m) => {
        const ms = m.scope === 'personal' ? 'personal' : 'shared';
        if (ms !== scope) return false;
        const mk = norm(m.content);
        return mk.includes(key) || key.includes(mk);
      })
    ) {
      continue;
    }
    seen.add(scopedKey);
    const section =
      item.section === 'you' || item.section === 'area'
        ? item.section
        : inferMemorySection(item.category);
    const title = (item.title?.trim() || deriveMemoryTitle(clean, item.category)).slice(0, 60);
    additions.push({
      id: `mem_ai_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      content: clean,
      category: item.category,
      sourceAssistant,
      scope,
      ownerPersona: item.ownerPersona || sourceAssistant,
      section,
      createdAt: now,
      updatedAt: now,
    });
  }
  return additions.length > 0 ? [...additions, ...existing].slice(0, 150) : existing;
}

export function buildAttachedFileAttachment(
  name: string,
  content: string,
  options?: { mimeType?: string; sizeBytes?: number; dataUrl?: string },
): ChatAttachment {
  return {
    id: `file_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'file',
    name,
    mimeType: options?.mimeType || 'text/plain',
    ...(typeof options?.sizeBytes === 'number' ? { sizeBytes: options.sizeBytes } : {}),
    ...(options?.dataUrl ? { dataUrl: options.dataUrl } : {}),
    ...(content ? { textContent: content.slice(0, 12000) } : {}),
  };
}
