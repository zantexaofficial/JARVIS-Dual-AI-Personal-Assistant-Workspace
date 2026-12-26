import type {
  AssistantId,
  Conversation,
  MemoryItem,
  MemoryOperation,
  MemoryScope,
  MemorySection,
} from '../types.ts';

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

export function inferMemorySection(category: MemoryItem['category']): MemorySection {
  return category === 'project' || category === 'workflow' ? 'area' : 'you';
}

export function deriveMemoryTitle(content: string, category?: MemoryItem['category']): string {
  const cleaned = content.trim().replace(/\s+/g, ' ');
  if (!cleaned) return category === 'project' ? 'Area' : 'Profile';

  if (/\b(?:preferred\s+name|user'?s\s+name|mera\s+naam|my\s+name\s+is)\b/i.test(cleaned)) {
    return 'Profile';
  }
  if (/\b(?:interested\s+in|interests?|hobbies?|shauq)\b/i.test(cleaned)) {
    return 'Interests';
  }
  if (/\b(?:city|shehar|lives?\s+in|from\s+[A-Z])\b/i.test(cleaned) && cleaned.length < 64) {
    return 'Location';
  }

  const stripped = cleaned
    .replace(/^(?:user(?:'s|\s+is|\s+wants|\s+prefers|\s+likes|\s+runs|\s+works\s+(?:on|at|in))?\s+)/i, '')
    .replace(/[.!?]+$/, '')
    .trim();
  const base = stripped || cleaned;
  const words = base.split(/\s+/).slice(0, 4).join(' ');
  const capped = words.length > 36 ? `${words.slice(0, 35).trim()}…` : words;
  return capped ? capped.charAt(0).toUpperCase() + capped.slice(1) : 'Note';
}

export function normalizeMemoryItem(m: MemoryItem): MemoryItem {
  const scope: MemoryScope = m.scope === 'personal' ? 'personal' : 'shared';
  const ownerPersona: AssistantId =
    m.ownerPersona === 'hania' || m.ownerPersona === 'jarvis'
      ? m.ownerPersona
      : m.sourceAssistant === 'hania'
        ? 'hania'
        : 'jarvis';
  const section: MemorySection =
    m.section === 'you' || m.section === 'area' ? m.section : inferMemorySection(m.category);
  const title =
    typeof m.title === 'string' && m.title.trim()
      ? m.title.trim().slice(0, 60)
      : deriveMemoryTitle(m.content, m.category);

  return {
    ...m,
    title,
    scope,
    ownerPersona,
    section,
  };
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatMemoryUpdatedDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Updated recently';
  return `Updated ${MONTH_SHORT[d.getMonth()]} ${d.getDate()}`;
}

export interface MemoryScopeHint {
  scope: MemoryScope;
  ownerPersona?: AssistantId;
  cleanedText: string;
}

export function parseMemoryScopeHint(
  text: string,
  defaultAssistant: AssistantId,
): MemoryScopeHint {
  const trimmed = text.trim();
  const haniaMatch = trimmed.match(/^(?:(?:sirf\s+hania|hania\s+only|hania\s+personal|for\s+hania\s+only)\s*[:\-]\s*)(.+)$/i);
  if (haniaMatch) {
    return { scope: 'personal', ownerPersona: 'hania', cleanedText: haniaMatch[1].trim() };
  }
  const jarvisMatch = trimmed.match(/^(?:(?:sirf\s+jarvis|jarvis\s+only|jarvis\s+personal|for\s+jarvis\s+only)\s*[:\-]\s*)(.+)$/i);
  if (jarvisMatch) {
    return { scope: 'personal', ownerPersona: 'jarvis', cleanedText: jarvisMatch[1].trim() };
  }
  const sharedMatch = trimmed.match(/^(?:(?:shared|dono\s+ke\s+liye|both)\s*[:\-]\s*)(.+)$/i);
  if (sharedMatch) {
    return { scope: 'shared', ownerPersona: defaultAssistant, cleanedText: sharedMatch[1].trim() };
  }
  return { scope: 'shared', ownerPersona: defaultAssistant, cleanedText: trimmed };
}

export interface AddMemoryOptions {
  title?: string;
  scope?: MemoryScope;
  ownerPersona?: AssistantId;
  section?: MemorySection;
}

export function addMemoryItem(
  existing: MemoryItem[],
  content: string,
  category: MemoryItem['category'],
  sourceAssistant: AssistantId,
  options?: AddMemoryOptions,
): MemoryItem[] {
  const trimmed = content.trim().replace(/\s+/g, ' ').slice(0, 320);
  if (!trimmed || !isSafeDurableMemory(trimmed)) return existing;

  const scope: MemoryScope = options?.scope === 'personal' ? 'personal' : 'shared';
  const ownerPersona: AssistantId = options?.ownerPersona ?? sourceAssistant;
  const section: MemorySection = options?.section ?? inferMemorySection(category);
  const title = (options?.title?.trim() || deriveMemoryTitle(trimmed, category)).slice(0, 60);

  // Avoid exact case-insensitive duplicates inside same scope & persona
  if (
    existing.some((m) => {
      const nm = normalizeMemoryItem(m);
      const sameOwner = scope === 'shared' ? nm.scope === 'shared' : nm.scope === 'personal' && nm.ownerPersona === ownerPersona;
      return sameOwner && nm.content.trim().toLowerCase() === trimmed.toLowerCase();
    })
  ) {
    return existing;
  }

  const now = new Date().toISOString();
  return [
    {
      id: `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      content: trimmed,
      category,
      sourceAssistant,
      scope,
      ownerPersona,
      section,
      createdAt: now,
      updatedAt: now,
    },
    ...existing,
  ];
}

export interface ApplyMemoryOperationsResult {
  nextMemories: MemoryItem[];
  added: MemoryItem[];
  updated: MemoryItem[];
  deletedIds: string[];
  summaryLines: string[];
}

export function applyMemoryOperations(
  existing: MemoryItem[],
  ops: MemoryOperation[],
  defaultAssistant: AssistantId,
): ApplyMemoryOperationsResult {
  let working = existing.map(normalizeMemoryItem);
  const added: MemoryItem[] = [];
  const updated: MemoryItem[] = [];
  const deletedIds: string[] = [];
  const summaryLines: string[] = [];
  const now = new Date().toISOString();

  for (const op of ops) {
    if (!op || typeof op !== 'object') continue;

    if (op.action === 'delete') {
      let targets: MemoryItem[] = [];
      if (op.id) {
        targets = working.filter((m) => m.id === op.id);
      }
      if (targets.length === 0) {
        const query = [op.matchQuery, op.title, op.content].filter(
          (v): v is string => typeof v === 'string' && v.trim().length >= 2,
        );
        if (query.length > 0) {
          targets = findMemoriesToForget(working, query, false);
        }
      }
      if (targets.length > 0) {
        const idSet = new Set(targets.map((t) => t.id));
        working = working.filter((m) => !idSet.has(m.id));
        for (const t of targets) {
          deletedIds.push(t.id);
          summaryLines.push(`Deleted "${t.title || t.content.slice(0, 32)}"`);
        }
      }
      continue;
    }

    if (op.action === 'update') {
      let idx = op.id ? working.findIndex((m) => m.id === op.id) : -1;
      if (idx < 0) {
        const q = (op.matchQuery || op.title || '').trim().toLowerCase();
        if (q.length >= 2) {
          idx = working.findIndex((m) => {
            const nm = normalizeMemoryItem(m);
            return (
              (nm.title || '').toLowerCase().includes(q) ||
              nm.content.toLowerCase().includes(q)
            );
          });
        }
      }
      if (idx >= 0) {
        const current = working[idx];
        const nextContent =
          typeof op.content === 'string' && op.content.trim()
            ? op.content.trim().replace(/\s+/g, ' ').slice(0, 320)
            : current.content;
        if (!isSafeDurableMemory(nextContent)) continue;

        const nextCategory =
          op.category === 'preference' ||
          op.category === 'project' ||
          op.category === 'workflow' ||
          op.category === 'fact'
            ? op.category
            : current.category;
        const nextScope: MemoryScope =
          op.scope === 'personal' || op.scope === 'shared' ? op.scope : current.scope || 'shared';
        const nextPersona: AssistantId =
          op.ownerPersona === 'hania' || op.ownerPersona === 'jarvis'
            ? op.ownerPersona
            : current.ownerPersona || current.sourceAssistant;
        const nextSection: MemorySection =
          op.section === 'you' || op.section === 'area'
            ? op.section
            : current.section || inferMemorySection(nextCategory);
        const nextTitle = (
          typeof op.title === 'string' && op.title.trim()
            ? op.title.trim()
            : current.title || deriveMemoryTitle(nextContent, nextCategory)
        ).slice(0, 60);

        const patched: MemoryItem = {
          ...current,
          title: nextTitle,
          content: nextContent,
          category: nextCategory,
          scope: nextScope,
          ownerPersona: nextPersona,
          section: nextSection,
          updatedAt: now,
        };
        working[idx] = patched;
        updated.push(patched);
        summaryLines.push(`Updated "${nextTitle}"`);
      } else if (typeof op.content === 'string' && op.content.trim()) {
        // Fallback: treat unmatched update with valid content as an add so user edits aren't lost
        const cleanContent = op.content.trim().replace(/\s+/g, ' ').slice(0, 320);
        if (!isSafeDurableMemory(cleanContent)) continue;
        const nextCat = op.category || 'fact';
        const newItem: MemoryItem = {
          id: `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          title: (op.title?.trim() || deriveMemoryTitle(cleanContent, nextCat)).slice(0, 60),
          content: cleanContent,
          category: nextCat,
          sourceAssistant: op.ownerPersona || defaultAssistant,
          scope: op.scope === 'personal' ? 'personal' : 'shared',
          ownerPersona: op.ownerPersona || defaultAssistant,
          section: op.section || inferMemorySection(nextCat),
          createdAt: now,
          updatedAt: now,
        };
        working = [newItem, ...working];
        added.push(newItem);
        summaryLines.push(`Added "${newItem.title}"`);
      }
      continue;
    }

    if (op.action === 'add' && typeof op.content === 'string') {
      const cleanContent = op.content.trim().replace(/\s+/g, ' ').slice(0, 320);
      if (cleanContent.length < 4 || !isSafeDurableMemory(cleanContent)) continue;
      const scope: MemoryScope = op.scope === 'personal' ? 'personal' : 'shared';
      const ownerPersona: AssistantId = op.ownerPersona || defaultAssistant;
      const category = op.category || 'fact';
      const section: MemorySection = op.section || inferMemorySection(category);
      const title = (op.title?.trim() || deriveMemoryTitle(cleanContent, category)).slice(0, 60);

      const duplicate = working.some((m) => {
        const sameOwner =
          scope === 'shared'
            ? m.scope === 'shared'
            : m.scope === 'personal' && m.ownerPersona === ownerPersona;
        return sameOwner && m.content.trim().toLowerCase() === cleanContent.toLowerCase();
      });
      if (duplicate) continue;

      const newItem: MemoryItem = {
        id: `mem_ai_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        title,
        content: cleanContent,
        category,
        sourceAssistant: ownerPersona,
        scope,
        ownerPersona,
        section,
        createdAt: now,
        updatedAt: now,
      };
      working = [newItem, ...working];
      added.push(newItem);
      summaryLines.push(`Added "${title}"`);
    }
  }

  return {
    nextMemories: working.slice(0, 150),
    added,
    updated,
    deletedIds,
    summaryLines,
  };
}

export function extractMemoryCandidateFromMessage(text: string): string | null {
  const m = text.match(
    /^(?:remember that|please remember|note that|yaad rakhna|yaad rakho)\s+(.{4,240})$/i,
  );
  if (!m) return null;
  const candidate = m[1].trim().replace(/[.]+$/, '');
  return isSafeDurableMemory(candidate) ? candidate : null;
}

export function detectShowMemoryIntent(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  return /\b(?:meri\s+memory\s+dikhao|memory\s+dikhao|show\s+(?:my\s+)?memory|list\s+(?:my\s+)?memor(?:y|ies)|what\s+do\s+you\s+remember|tumhein\s+mere\s+bare\s+mein\s+kya\s+yaad\s+hai|mere\s+bare\s+mein\s+kya\s+yaad\s+hai|kya\s+kya\s+yaad\s+hai)\b/i.test(
    clean,
  );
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
  'hata', 'do', 'jarvis', 'hania', 'dono', 'both',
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
    const haystack = `${mem.title || ''} ${mem.content}`.toLowerCase();
    return normalizedTokens.some((tok) => haystack.includes(tok));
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
  const clean = firstPrompt
    .replace(/^(?:hey|hi|hello|suno|bhai|yaar|jarvis|hania|please|can you|could you|help me with|mujhe|mujhe batao)\b[:,\s]*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 'New conversation';
  const words = clean.split(' ');
  if (words.length > 5) {
    const truncated = words.slice(0, 5).join(' ');
    return (truncated.charAt(0).toUpperCase() + truncated.slice(1)).slice(0, 38) + '…';
  }
  return clean.charAt(0).toUpperCase() + clean.slice(1);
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
