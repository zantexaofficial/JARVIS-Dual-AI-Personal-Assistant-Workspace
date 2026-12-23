import type { AssistantId, Conversation, MemoryItem } from '../types.ts';

const SENSITIVE_PII_PATTERNS: RegExp[] = [
  /\b(?:password|passcode|pin\s*code|secret\s*key|api\s*key|cvv|cvc)\b/i,
  /\b\d{5}-\d{7}-\d\b/, // Pakistani CNIC
  /\b(?:cnic|national\s*id|id\s*card\s*no|nicop)\s*[:#-]?\s*\d{6,}/i,
  /\b(?:[A-Z]{2}\d{2}[A-Z0-9]{10,30})\b/, // IBAN
  /\b(?:bank\s*account|account\s*(?:no|number)|routing\s*number|card\s*(?:no|number))\b/i,
  /\b(?:\d[ -]?){13,19}\b/, // Credit/debit card or long account digits
];

/**
 * Blocks passwords, card numbers, CNIC/national IDs, and bank account details
 * from ever being persisted into long-term memory.
 */
export function isSafeDurableMemory(text: string): boolean {
  const cleaned = text.trim();
  if (cleaned.length < 3) return false;
  return !SENSITIVE_PII_PATTERNS.some((pattern) => pattern.test(cleaned));
}

export function addMemoryItem(
  existing: MemoryItem[],
  content: string,
  category: MemoryItem['category'],
  sourceAssistant: AssistantId,
): MemoryItem[] {
  const trimmed = content.trim().replace(/\s+/g, ' ').slice(0, 320);
  if (!trimmed || !isSafeDurableMemory(trimmed)) return existing;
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
  const m = text.match(/^(?:remember that|please remember|note that|yaad rakhna|yaad rakho)\s+(.{4,240})$/i);
  if (!m) return null;
  const candidate = m[1].trim().replace(/[.]+$/, '');
  return isSafeDurableMemory(candidate) ? candidate : null;
}

export interface ForgetIntent {
  isForgetAll: boolean;
  topicQuery: string;
}

const STOP_WORDS = new Set([
  'ye', 'yeh', 'wo', 'woh', 'bhool', 'jao', 'jaao', 'bhul', 'please', 'plz',
  'forget', 'remove', 'delete', 'clear', 'erase', 'about', 'that', 'this',
  'meri', 'mere', 'mera', 'memory', 'se', 'ko', 'ka', 'ki', 'ke', 'mein',
  'from', 'my', 'the', 'fact', 'item', 'yaad', 'mat', 'rakhna', 'rakho',
]);

/**
 * Detects explicit user privacy commands like "ye bhool jao", "forget React",
 * or "forget everything about me".
 */
export function detectForgetIntent(text: string): ForgetIntent | null {
  const clean = text.trim();
  if (!clean) return null;

  if (
    /\b(?:sab\s+(?:kuch\s+)?bhool\s+jao|everything\s+(?:you\s+remember|in\s+memory)|forget\s+(?:everything|all\s+memories)|clear\s+(?:all\s+)?(?:my\s+)?memor(?:y|ies))\b/i.test(
      clean,
    )
  ) {
    return { isForgetAll: true, topicQuery: '' };
  }

  const forgetVerb =
    /\b(?:ye\s+bhool\s+jao|bhool\s+jao|bhul\s+jao|forget\s+(?:that|this|my|about)?|remove\s+from\s+memory|delete\s+from\s+memory|yaad\s+mat\s+rakhna)\b/i;
  if (!forgetVerb.test(clean)) return null;

  const remainder = clean
    .replace(/\b(?:ye|yeh|please|plz)\b/gi, ' ')
    .replace(/\b(?:bhool\s+jao|bhul\s+jao|forget|remove\s+from\s+memory|delete\s+from\s+memory|yaad\s+mat\s+rakhna)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return { isForgetAll: false, topicQuery: remainder };
}

/**
 * Matches saved memories against explicit forget targets or topic query.
 */
export function findMemoriesToForget(
  memories: MemoryItem[],
  queryTokens: string[],
  fallbackToLatest = false,
): MemoryItem[] {
  if (memories.length === 0) return [];
  const normalizedTokens = queryTokens
    .flatMap((q) => q.toLowerCase().split(/\s+/))
    .map((w) => w.replace(/[^\p{L}\p{N}-]/gu, ''))
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));

  if (normalizedTokens.length === 0) {
    return fallbackToLatest ? [memories[0]] : [];
  }

  return memories.filter((mem) => {
    const lower = mem.content.toLowerCase();
    return normalizedTokens.some((tok) => lower.includes(tok));
  });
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
