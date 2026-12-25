import type { MessageSource } from '../types.ts';

export type SkillId =
  | 'research'
  | 'code'
  | 'plan'
  | 'summarize'
  | 'brainstorm'
  | 'blizzard'
  | 'melt';

export interface SkillDefinition {
  id: SkillId;
  command: SkillId;
  label: string;
  chipLabel: string;
  description: string;
  category: 'workflow' | 'tool' | 'seasonal';
  badge?: string;
  mode: 'chip' | 'instant';
  enableWebSearch?: boolean;
  enableCodeFormatting?: boolean;
  comingSoon?: boolean;
  placeholder: string;
  systemAddendum: string;
}

export const SKILL_DEFINITIONS: SkillDefinition[] = [
  {
    id: 'research',
    command: 'research',
    label: 'Deep Research',
    chipLabel: '/research',
    description: 'Search the live web with Google Search and cite clickable sources',
    category: 'tool',
    badge: 'Web',
    mode: 'chip',
    enableWebSearch: true,
    placeholder: 'What should I research with live web sources?',
    systemAddendum: [
      'ACTIVE SKILL: /research (Live Web Research).',
      '- Use Google Search grounding to verify facts, current dates, versions, prices, or recent news.',
      '- Structure your response clearly with: (1) Direct Answer, (2) Key Findings (bullet points), and (3) Caveats or Open Questions if anything is uncertain.',
      '- Only state facts supported by your search results. Never invent URLs, numbers, or fake citations.',
    ].join('\n'),
  },
  {
    id: 'code',
    command: 'code',
    label: 'Code Architect',
    chipLabel: '/code',
    description: 'Return complete, runnable code in syntax-highlighted blocks with copy',
    category: 'tool',
    badge: 'Dev',
    mode: 'chip',
    enableCodeFormatting: true,
    placeholder: 'Describe the code, component, or bug to solve…',
    systemAddendum: [
      'ACTIVE SKILL: /code (Code Architect).',
      '- Provide a brief 1–2 sentence overview, then return COMPLETE, working, production-ready code inside properly language-tagged fenced code blocks (e.g. ```tsx, ```ts, ```python, ```bash).',
      '- Never leave placeholders like "// ...rest of code" or omit imports/types.',
      '- Mention any required packages or edge cases concisely after the code block.',
    ].join('\n'),
  },
  {
    id: 'plan',
    command: 'plan',
    label: 'Plan & Checklist',
    chipLabel: '/plan',
    description: 'Break a goal into clear steps with a saveable task checklist',
    category: 'workflow',
    badge: 'Tasks',
    mode: 'chip',
    placeholder: 'What goal or project should I turn into a plan?',
    systemAddendum: [
      'ACTIVE SKILL: /plan (Structured Plan & Saveable Checklist).',
      '- Respond with a crisp goal summary, then a realistic step-by-step plan grouped into phases if helpful.',
      '- ALWAYS finish with a "## Checklist" section containing 3 to 8 concrete, actionable markdown checkboxes using the exact format:',
      '- [ ] Specific actionable step',
      '- Keep each checklist item concise (under 100 characters) and ready to save into the user task list.',
    ].join('\n'),
  },
  {
    id: 'summarize',
    command: 'summarize',
    label: 'Crisp Summary',
    chipLabel: '/summarize',
    description: 'Distill notes, threads, or pasted text into executive takeaways',
    category: 'workflow',
    mode: 'chip',
    placeholder: 'Paste notes, an article, or ask what to summarize…',
    systemAddendum: [
      'ACTIVE SKILL: /summarize (Executive Summary).',
      '- Format the summary cleanly with these exact sections:',
      '  - **TL;DR** (1–2 crisp sentences)',
      '  - **Key Takeaways** (bullet points)',
      '  - **Decisions / Risks** (only if present in the input)',
      '  - **Next Actions** (markdown checkboxes `- [ ] ...` if action items exist)',
      '- Do not add filler or repeat the source text verbatim.',
    ].join('\n'),
  },
  {
    id: 'brainstorm',
    command: 'brainstorm',
    label: 'Brainstorm Angles',
    chipLabel: '/brainstorm',
    description: 'Generate 5 distinct practical angles plus one top recommendation',
    category: 'workflow',
    mode: 'chip',
    placeholder: 'What topic, product, or idea are we brainstorming?',
    systemAddendum: [
      'ACTIVE SKILL: /brainstorm (Creative Divergence).',
      '- Produce exactly 5 distinct, practical ideas or angles (avoid repetitive variations).',
      '- For each angle, give a bold short title, 1-line hook/approach, and key trade-off.',
      '- End with a concise **Top Pick** explaining which angle to test first and why.',
    ].join('\n'),
  },
  {
    id: 'blizzard',
    command: 'blizzard',
    label: 'Summon Blizzard',
    chipLabel: '/blizzard',
    description: 'Send a festive snowstorm and pile fresh snow onto the input',
    category: 'seasonal',
    badge: 'Winter',
    mode: 'instant',
    placeholder: '',
    systemAddendum: '',
  },
  {
    id: 'melt',
    command: 'melt',
    label: 'Shake & Smash Snow',
    chipLabel: '/melt',
    description: 'Blast the snowdrift off your chat input in one avalanche',
    category: 'seasonal',
    badge: 'Winter',
    mode: 'instant',
    placeholder: '',
    systemAddendum: '',
  },
];

const SKILL_MAP = new Map<string, SkillDefinition>(SKILL_DEFINITIONS.map((s) => [s.id, s]));

export function isValidSkillId(value: unknown): value is SkillId {
  return typeof value === 'string' && SKILL_MAP.has(value);
}

export function getSkillDefinition(skillId: string | null | undefined): SkillDefinition | null {
  if (!skillId) return null;
  return SKILL_MAP.get(skillId) ?? null;
}

export function buildSkillSystemAddendum(skillId: string | null | undefined): string {
  const def = getSkillDefinition(skillId);
  return def && def.mode === 'chip' ? def.systemAddendum : '';
}

export function formatSkillUserLabel(skillId: string | null | undefined): string | null {
  const def = getSkillDefinition(skillId);
  return def ? def.chipLabel : null;
}

export function filterSkillDefinitions(query: string): SkillDefinition[] {
  const q = query.trim().toLowerCase();
  if (!q) return SKILL_DEFINITIONS;
  return SKILL_DEFINITIONS.filter(
    (skill) =>
      skill.command.toLowerCase().includes(q) ||
      skill.label.toLowerCase().includes(q) ||
      skill.description.toLowerCase().includes(q),
  );
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function dedupeSources(raw: MessageSource[]): MessageSource[] {
  const seen = new Set<string>();
  const out: MessageSource[] = [];
  for (const item of raw) {
    if (!item || typeof item.url !== 'string') continue;
    const url = item.url.trim();
    if (!url || !isSafeHttpUrl(url) || seen.has(url)) continue;
    seen.add(url);
    const title =
      typeof item.title === 'string' && item.title.trim()
        ? item.title.trim().slice(0, 180)
        : undefined;
    const domain =
      typeof item.domain === 'string' && item.domain.trim()
        ? item.domain.trim().toLowerCase().replace(/^www\./, '').slice(0, 120)
        : getSourceDomainLabel(url);
    const faviconUrl =
      typeof item.faviconUrl === 'string' && item.faviconUrl.trim() && isSafeHttpUrl(item.faviconUrl.trim())
        ? item.faviconUrl.trim()
        : undefined;
    const publishedDate =
      typeof item.publishedDate === 'string' && item.publishedDate.trim()
        ? item.publishedDate.trim().slice(0, 64)
        : undefined;
    const snippet =
      typeof item.snippet === 'string' && item.snippet.trim()
        ? item.snippet.trim().slice(0, 280)
        : undefined;

    out.push({
      url,
      ...(title ? { title } : {}),
      ...(domain ? { domain } : {}),
      ...(faviconUrl ? { faviconUrl } : {}),
      ...(publishedDate ? { publishedDate } : {}),
      ...(snippet ? { snippet } : {}),
    });
    if (out.length >= 12) break;
  }
  return out;
}

/**
 * Extracts grounded Google Search url_citation annotations from a Gemini Interactions object
 * (or streaming step/event payload). Never invents URLs.
 */
export function extractSourcesFromInteraction(interaction: unknown): MessageSource[] {
  if (!interaction || typeof interaction !== 'object') return [];
  const collected: MessageSource[] = [];
  const steps = (interaction as { steps?: unknown }).steps;
  if (!Array.isArray(steps)) return [];

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const stepObj = step as { type?: unknown; content?: unknown };
    if (stepObj.type !== 'model_output' || !Array.isArray(stepObj.content)) continue;
    for (const block of stepObj.content) {
      if (!block || typeof block !== 'object') continue;
      const blockObj = block as { type?: unknown; annotations?: unknown };
      if (blockObj.type !== 'text' || !Array.isArray(blockObj.annotations)) continue;
      for (const ann of blockObj.annotations) {
        if (!ann || typeof ann !== 'object') continue;
        const annObj = ann as { type?: unknown; url?: unknown; title?: unknown };
        if (annObj.type === 'url_citation' && typeof annObj.url === 'string') {
          collected.push({
            url: annObj.url,
            title: typeof annObj.title === 'string' ? annObj.title : undefined,
          });
        }
      }
    }
  }
  return dedupeSources(collected);
}

/**
 * Extracts actionable checklist items from a /plan or /summarize markdown reply.
 * Strictly checks explicit markdown checkboxes (`- [ ] ...` / `* [ ] ...` / `- [x] ...`).
 */
export function extractPlanChecklistItems(markdown: string): string[] {
  if (!markdown) return [];
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, '');
  const lines = withoutCode.split(/\r?\n/);
  const items: string[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const m = line.match(/^\s*(?:[-*]|\d+\.)\s+\[([ xX])\]\s+(.+)$/);
    if (!m) continue;
    const cleaned = m[2]
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(cleaned);
    if (items.length >= 20) break;
  }

  return items;
}

export function getSourceDomainLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

const PUBLISHER_NAMES: Record<string, string> = {
  'reuters.com': 'Reuters',
  'apnews.com': 'AP News',
  'bbc.com': 'BBC News',
  'bbc.co.uk': 'BBC News',
  'cnn.com': 'CNN',
  'dawn.com': 'Dawn',
  'geo.tv': 'Geo News',
  'tribune.com.pk': 'Express Tribune',
  'aljazeera.com': 'Al Jazeera',
  'nytimes.com': 'New York Times',
  'washingtonpost.com': 'Washington Post',
  'theguardian.com': 'The Guardian',
  'wsj.com': 'Wall Street Journal',
  'ft.com': 'Financial Times',
  'bloomberg.com': 'Bloomberg',
  'cnbc.com': 'CNBC',
  'economist.com': 'The Economist',
  'npr.org': 'NPR',
  'dw.com': 'DW News',
  'france24.com': 'France 24',
  'techcrunch.com': 'TechCrunch',
  'theverge.com': 'The Verge',
  'arstechnica.com': 'Ars Technica',
  'wired.com': 'Wired',
  'github.com': 'GitHub',
  'react.dev': 'React',
  'nodejs.org': 'Node.js',
  'typescriptlang.org': 'TypeScript',
  'developer.mozilla.org': 'MDN Web Docs',
  'docs.python.org': 'Python Docs',
  'openai.com': 'OpenAI',
  'blog.google': 'Google Blog',
  'ai.google.dev': 'Google AI',
  'deepmind.google': 'Google DeepMind',
  'microsoft.com': 'Microsoft',
  'devblogs.microsoft.com': 'Microsoft DevBlogs',
  'apple.com': 'Apple',
  'weather.com': 'Weather.com',
  'espncricinfo.com': 'ESPNcricinfo',
  'espn.com': 'ESPN',
  'nature.com': 'Nature',
  'who.int': 'WHO',
  'un.org': 'United Nations',
  'imf.org': 'IMF',
  'worldbank.org': 'World Bank',
  'nasa.gov': 'NASA',
  'wikipedia.org': 'Wikipedia',
  'en.wikipedia.org': 'Wikipedia',
  'finance.yahoo.com': 'Yahoo Finance',
  'yahoo.com': 'Yahoo',
  'marketwatch.com': 'MarketWatch',
  'tavily.com': 'Tavily',
};

export function formatSourcePublisherName(url: string, explicitDomain?: string): string {
  const host = (explicitDomain || getSourceDomainLabel(url)).trim().toLowerCase().replace(/^www\./, '');
  if (!host) return 'Web source';
  if (PUBLISHER_NAMES[host]) return PUBLISHER_NAMES[host];
  for (const [domain, label] of Object.entries(PUBLISHER_NAMES)) {
    if (host.endsWith(`.${domain}`)) return label;
  }
  return host;
}

export function getSourceFaviconUrl(url: string, explicitFavicon?: string): string | null {
  if (explicitFavicon && isSafeHttpUrl(explicitFavicon.trim())) {
    return explicitFavicon.trim();
  }
  const host = getSourceDomainLabel(url);
  if (!host || !host.includes('.')) return null;
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
}

export function formatSourceDate(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const year = parsed.getUTCFullYear();
  if (year < 1995 || year > 2100) return null;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export type TextCitationSegment =
  | { type: 'text'; value: string }
  | { type: 'citation'; index: number; label: string };

/**
 * Splits a plain text segment into regular text and clickable inline citation badges (`[1]`, `[2]`, `[1, 2]`).
 * Only converts references whose numeric index falls within `1..sourceCount`.
 */
export function parseTextWithCitations(
  text: string,
  sourceCount: number,
): TextCitationSegment[] {
  if (!text || sourceCount <= 0) {
    return text ? [{ type: 'text', value: text }] : [];
  }
  const re = /\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g;
  const out: TextCitationSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    const start = match.index;
    const nums = match[1]
      .split(',')
      .map((part) => Number(part.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= sourceCount);

    if (nums.length === 0) {
      continue;
    }

    if (start > lastIndex) {
      out.push({ type: 'text', value: text.slice(lastIndex, start) });
    }

    nums.forEach((n) => {
      out.push({ type: 'citation', index: n, label: `[${n}]` });
    });

    lastIndex = start + match[0].length;
  }

  if (lastIndex < text.length) {
    out.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return out;
}
