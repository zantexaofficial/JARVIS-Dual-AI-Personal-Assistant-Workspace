import type { Conversation, MemoryItem, Project } from '../types.ts';
import type { PersistedState } from './storage.ts';

/**
 * Estimates the UTF-8 byte size of a JSON-serializable payload safely in both browser and Node.
 */
export function estimateJsonByteSize(value: unknown): number {
  let json = '';
  try {
    json = JSON.stringify(value) ?? '';
  } catch {
    return 0;
  }
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(json).length;
  }
  let bytes = 0;
  for (let i = 0; i < json.length; i++) {
    const code = json.charCodeAt(i);
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

/**
 * Ensures a sanitized conversation message array stays strictly under Firestore's 1 MB document limit.
 * Preserves the newest messages first and trims oversized text/attachment fields only if needed.
 */
export function fitMessagesWithinByteBudget(
  messages: Array<Record<string, unknown>>,
  maxBytes = 750_000,
): Array<Record<string, unknown>> {
  if (messages.length === 0) return messages;
  const capped = messages.slice(-200);
  if (estimateJsonByteSize(capped) <= maxBytes) {
    return capped;
  }

  // First pass: trim heavy attachment textContent and source snippets while keeping full message text.
  const trimmedAttachments = capped.map((m) => {
    const copy: Record<string, unknown> = { ...m };
    if (Array.isArray(copy.attachments)) {
      copy.attachments = (copy.attachments as Array<Record<string, unknown>>).map((att) => {
        if (typeof att.textContent === 'string' && att.textContent.length > 1500) {
          return { ...att, textContent: att.textContent.slice(0, 1500) };
        }
        return att;
      });
    }
    if (Array.isArray(copy.sources)) {
      copy.sources = (copy.sources as Array<Record<string, unknown>>)
        .slice(0, 10)
        .map((s) => (typeof s.snippet === 'string' ? { ...s, snippet: s.snippet.slice(0, 160) } : s));
    }
    if (Array.isArray(copy.activityEvents)) {
      copy.activityEvents = (copy.activityEvents as Array<Record<string, unknown>>)
        .slice(-20)
        .map((ev) => ({
          ...ev,
          ...(typeof ev.detail === 'string' && ev.detail.length > 400
            ? { detail: ev.detail.slice(0, 400) }
            : {}),
          ...(typeof ev.memoryContent === 'string' && ev.memoryContent.length > 400
            ? { memoryContent: ev.memoryContent.slice(0, 400) }
            : {}),
          ...(Array.isArray(ev.results)
            ? {
                results: (ev.results as Array<Record<string, unknown>>)
                  .slice(0, 8)
                  .map((r) => (typeof r.snippet === 'string' ? { ...r, snippet: r.snippet.slice(0, 140) } : r)),
              }
            : {}),
        }));
    }
    if (typeof copy.searchSuggestionsHtml === 'string' && copy.searchSuggestionsHtml.length > 6000) {
      copy.searchSuggestionsHtml = copy.searchSuggestionsHtml.slice(0, 6000);
    }
    return copy;
  });

  if (estimateJsonByteSize(trimmedAttachments) <= maxBytes) {
    return trimmedAttachments;
  }

  // Second pass: drop oldest messages until total payload fits safely inside maxBytes.
  let startIdx = 0;
  while (startIdx < trimmedAttachments.length - 1) {
    const slice = trimmedAttachments.slice(startIdx);
    if (estimateJsonByteSize(slice) <= maxBytes) {
      return slice;
    }
    const step = Math.max(1, Math.floor(slice.length * 0.15));
    startIdx = Math.min(trimmedAttachments.length - 1, startIdx + step);
  }

  // Final safety: keep the very last message trimmed if it alone exceeds maxBytes.
  const last = { ...trimmedAttachments[trimmedAttachments.length - 1] };
  if (typeof last.content === 'string' && last.content.length > 8000) {
    last.content = last.content.slice(0, 8000);
  }
  delete last.attachments;
  return [last];
}

function getTimeMs(iso: string | undefined): number {
  if (!iso) return 0;
  const ts = new Date(iso).getTime();
  return Number.isNaN(ts) ? 0 : ts;
}

/**
 * Merges local (warm-cache / in-flight) state with a cloud snapshot without losing
 * newer local conversations, messages, memories, or projects.
 */
export function reconcileWorkspaceSnapshots(
  local: PersistedState,
  remote: PersistedState,
  options?: {
    preserveLocalOnlyIds?: {
      conversations?: ReadonlySet<string>;
      memories?: ReadonlySet<string>;
      projects?: ReadonlySet<string>;
    };
    excludeConversationIds?: ReadonlySet<string>;
  },
): PersistedState {
  const excludedConvs = options?.excludeConversationIds;
  // Conversations: prefer newer updatedAt (or richer message count on timestamp tie).
  const convMap = new Map<string, Conversation>();
  for (const rc of remote.conversations) {
    if (excludedConvs?.has(rc.id)) continue;
    convMap.set(rc.id, rc);
  }
  for (const lc of local.conversations) {
    if (excludedConvs?.has(lc.id)) continue;
    const rc = convMap.get(lc.id);
    if (!rc) {
      if (
        !options?.preserveLocalOnlyIds?.conversations ||
        options.preserveLocalOnlyIds.conversations.has(lc.id)
      ) {
        convMap.set(lc.id, lc);
      }
      continue;
    }
    const localTs = getTimeMs(lc.updatedAt);
    const remoteTs = getTimeMs(rc.updatedAt);
    if (localTs > remoteTs || (localTs === remoteTs && lc.messages.length > rc.messages.length)) {
      convMap.set(lc.id, lc);
    }
  }
  const conversations = Array.from(convMap.values()).sort(
    (a, b) => getTimeMs(b.updatedAt) - getTimeMs(a.updatedAt),
  );

  // Memories: prefer newer updatedAt and keep local-only unsynced memories.
  const memMap = new Map<string, MemoryItem>();
  for (const rm of remote.memories) {
    memMap.set(rm.id, rm);
  }
  for (const lm of local.memories) {
    const rm = memMap.get(lm.id);
    if (!rm) {
      if (
        !options?.preserveLocalOnlyIds?.memories ||
        options.preserveLocalOnlyIds.memories.has(lm.id)
      ) {
        memMap.set(lm.id, lm);
      }
      continue;
    }
    if (getTimeMs(lm.updatedAt) > getTimeMs(rm.updatedAt)) {
      memMap.set(lm.id, lm);
    }
  }
  const memories = Array.from(memMap.values()).sort(
    (a, b) => getTimeMs(b.updatedAt) - getTimeMs(a.updatedAt),
  );

  // Projects: prefer newer updatedAt and keep local-only unsynced projects.
  const projMap = new Map<string, Project>();
  for (const rp of remote.projects) {
    projMap.set(rp.id, rp);
  }
  for (const lp of local.projects) {
    const rp = projMap.get(lp.id);
    if (!rp) {
      if (
        !options?.preserveLocalOnlyIds?.projects ||
        options.preserveLocalOnlyIds.projects.has(lp.id)
      ) {
        projMap.set(lp.id, lp);
      }
      continue;
    }
    if (getTimeMs(lp.updatedAt) > getTimeMs(rp.updatedAt)) {
      projMap.set(lp.id, lp);
    }
  }
  const projects = Array.from(projMap.values()).sort(
    (a, b) => getTimeMs(b.updatedAt) - getTimeMs(a.updatedAt),
  );

  return {
    ...remote,
    conversations,
    memories,
    projects,
  };
}

export function isFirestoreNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    const msg = String(err || '').toLowerCase();
    return msg.includes('not-found') || msg.includes('no document to update');
  }
  const code = 'code' in err ? String((err as { code?: unknown }).code || '').toLowerCase() : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return code === 'not-found' || msg.includes('not-found') || msg.includes('no document to update');
}

export function isFirestorePermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    const msg = String(err || '').toLowerCase();
    return msg.includes('permission-denied') || msg.includes('missing or insufficient permissions');
  }
  const code = 'code' in err ? String((err as { code?: unknown }).code || '').toLowerCase() : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    code === 'permission-denied' ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions')
  );
}

function canonicalizeForSignature(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    // Normalize ISO date strings so .000Z vs Z never triggers a false dirty write
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)) {
      const ms = new Date(value).getTime();
      if (!Number.isNaN(ms)) return new Date(ms).toISOString();
    }
    return value;
  }
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonicalizeForSignature);
  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    const prop = record[key];
    if (prop !== undefined) {
      sorted[key] = canonicalizeForSignature(prop);
    }
  }
  return sorted;
}

/**
 * Produces a deterministic change signature for an entity so sync skips no-op writes
 * regardless of object key ordering or ISO millisecond formatting.
 */
export function computeEntitySyncSignature(entity: unknown): string {
  try {
    return JSON.stringify(canonicalizeForSignature(entity));
  } catch {
    return String(Date.now());
  }
}
