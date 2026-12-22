import type { AssistantId, Conversation, MemoryItem } from '../types.ts';

export function addMemoryItem(
  existing: MemoryItem[],
  content: string,
  category: MemoryItem['category'],
  sourceAssistant: AssistantId,
): MemoryItem[] {
  const trimmed = content.trim();
  if (!trimmed) return existing;
  // Avoid exact case-insensitive duplicates
  if (existing.some((m) => m.content.trim().toLowerCase() === trimmed.toLowerCase())) {
    return existing;
  }
  const now = new Date().toISOString();
  return [
    {
      id: `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      content: trimmed,
      category,
      sourceAssistant,
      createdAt: now,
      updatedAt: now,
    },
    ...existing,
  ];
}

export function extractMemoryCandidateFromMessage(text: string): string | null {
  const m = text.match(/^(?:remember that|please remember|note that|yaad rakhna)\s+(.{4,240})$/i);
  if (!m) return null;
  return m[1].trim().replace(/[.]+$/, '');
}

export function groupConversationsByDate(
  conversations: Conversation[],
  nowMs = Date.now(),
): { pinned: Conversation[]; today: Conversation[]; earlier: Conversation[] } {
  const pinned: Conversation[] = [];
  const today: Conversation[] = [];
  const earlier: Conversation[] = [];

  const startOfToday = new Date(nowMs);
  startOfToday.setHours(0, 0, 0, 0);
  const todayMs = startOfToday.getTime();

  const sorted = [...conversations]
    .filter((c) => !c.archived)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  for (const conv of sorted) {
    if (conv.pinned) {
      pinned.push(conv);
    } else if (new Date(conv.updatedAt).getTime() >= todayMs) {
      today.push(conv);
    } else {
      earlier.push(conv);
    }
  }
  return { pinned, today, earlier };
}

export function deriveConversationTitle(firstPrompt: string): string {
  const clean = firstPrompt.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New conversation';
  return clean.length > 42 ? `${clean.slice(0, 42).trim()}…` : clean;
}

export function filterConversationsByQuery(
  conversations: Conversation[],
  query: string,
): Conversation[] {
  const q = query.trim().toLowerCase();
  const visible = conversations.filter((c) => !c.archived);
  if (!q) return visible;
  return visible.filter(
    (c) =>
      c.title.toLowerCase().includes(q) ||
      c.messages.some((m) => m.content.toLowerCase().includes(q)),
  );
}
