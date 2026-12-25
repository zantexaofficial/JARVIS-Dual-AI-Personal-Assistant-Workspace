export const MAX_RECENT_SEARCHES = 8;

export function getRecentSearchStorageKey(uid?: string | null): string {
  const safeUid = (uid || 'guest').trim() || 'guest';
  return `jarvis.recentSearches.v1:${safeUid}`;
}

export function normalizeSearchTerm(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

export function pushRecentSearch(
  history: string[],
  raw: string,
  maxItems: number = MAX_RECENT_SEARCHES,
): string[] {
  const term = normalizeSearchTerm(raw);
  if (!term) return history.slice(0, maxItems);
  const lower = term.toLowerCase();
  const deduped = history.filter((item) => normalizeSearchTerm(item).toLowerCase() !== lower);
  return [term, ...deduped].slice(0, maxItems);
}

export function removeRecentSearch(history: string[], target: string): string[] {
  const lower = normalizeSearchTerm(target).toLowerCase();
  if (!lower) return history;
  return history.filter((item) => normalizeSearchTerm(item).toLowerCase() !== lower);
}

export function parseRecentSearches(
  raw: string | null,
  maxItems: number = MAX_RECENT_SEARCHES,
): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const entry of parsed) {
      if (typeof entry !== 'string') continue;
      const term = normalizeSearchTerm(entry);
      if (!term) continue;
      const key = term.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(term);
      if (out.length >= maxItems) break;
    }
    return out;
  } catch {
    return [];
  }
}
