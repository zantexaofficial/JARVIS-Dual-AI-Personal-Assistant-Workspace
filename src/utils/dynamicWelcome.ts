import type { AssistantId } from '../types.ts';

export type WelcomeMood = 'auto' | 'focused' | 'creative' | 'relaxed' | 'momentum';

export type WelcomeIconKey =
  | 'sunrise'
  | 'sun'
  | 'sunset'
  | 'moon'
  | 'sparkles'
  | 'calendar'
  | 'flame'
  | 'code'
  | 'compass'
  | 'target'
  | 'lightbulb'
  | 'coffee'
  | 'snowflake'
  | 'trending'
  | 'brain'
  | 'check-square';

export interface DynamicGreetingSlide {
  id: string;
  headline: string;
  subtitle: string;
  contextLabel: string;
  iconKey: WelcomeIconKey;
}

export interface DynamicTrendChip {
  id: string;
  label: string;
  prompt: string;
  iconKey: WelcomeIconKey;
  isPersonalized: boolean;
}

export interface DynamicStarterCard {
  id: string;
  label: string;
  prompt: string;
  iconKey: WelcomeIconKey;
  badge?: string;
}

export interface DynamicWelcomeInput {
  now: Date;
  addressMeAs: string;
  assistantId: AssistantId;
  assistantName: string;
  openTasksCount: number;
  completedTasksCount: number;
  recentConvTitles: string[];
  recentProjects?: string[];
  memoryTexts: string[];
  mood?: WelcomeMood;
  winterEnabled?: boolean;
}

export interface DynamicWelcomeState {
  timeBand: 'dawn' | 'morning' | 'midday' | 'afternoon' | 'evening' | 'late-night';
  dayLabel: string;
  seasonLabel: string;
  yearPhase: 'year-end' | 'new-year' | 'regular';
  detectedInterests: string[];
  greetings: DynamicGreetingSlide[];
  trends: DynamicTrendChip[];
  starters: DynamicStarterCard[];
}

export interface AiWelcomePayload {
  greetings: DynamicGreetingSlide[];
  starters: DynamicStarterCard[];
  generatedAt: string;
}

const VALID_ICON_KEYS = new Set<WelcomeIconKey>([
  'sunrise',
  'sun',
  'sunset',
  'moon',
  'sparkles',
  'calendar',
  'flame',
  'code',
  'compass',
  'target',
  'lightbulb',
  'coffee',
  'snowflake',
  'trending',
  'brain',
  'check-square',
]);

function clampLine(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/\s+/g, ' ').replace(/^["'“”]+|["'“”]+$/g, '').trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function safeIconKey(raw: unknown, fallback: WelcomeIconKey = 'sparkles'): WelcomeIconKey {
  return typeof raw === 'string' && VALID_ICON_KEYS.has(raw as WelcomeIconKey)
    ? (raw as WelcomeIconKey)
    : fallback;
}

export function sanitizeAiWelcomePayload(raw: unknown, nonce = Date.now()): AiWelcomePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { greetings?: unknown; starters?: unknown };

  const greetings: DynamicGreetingSlide[] = [];
  if (Array.isArray(obj.greetings)) {
    for (let i = 0; i < obj.greetings.length && greetings.length < 8; i += 1) {
      const g = obj.greetings[i] as Record<string, unknown> | null;
      if (!g || typeof g !== 'object') continue;
      const headline = clampLine(g.headline, 38);
      const subtitle = clampLine(g.subtitle, 82);
      const contextLabel = clampLine(g.contextLabel, 28) || 'Live';
      if (!headline || !subtitle) continue;
      greetings.push({
        id: `ai-g-${nonce}-${i}`,
        headline,
        subtitle,
        contextLabel,
        iconKey: safeIconKey(g.iconKey, 'sparkles'),
      });
    }
  }

  const starters: DynamicStarterCard[] = [];
  if (Array.isArray(obj.starters)) {
    for (let i = 0; i < obj.starters.length && starters.length < 8; i += 1) {
      const s = obj.starters[i] as Record<string, unknown> | null;
      if (!s || typeof s !== 'object') continue;
      const label = clampLine(s.label, 22);
      const prompt = clampLine(s.prompt, 260);
      const badgeRaw = clampLine(s.badge, 12);
      if (!label || !prompt) continue;
      starters.push({
        id: `ai-s-${nonce}-${i}`,
        label,
        prompt,
        iconKey: safeIconKey(s.iconKey, 'lightbulb'),
        ...(badgeRaw ? { badge: badgeRaw } : {}),
      });
    }
  }

  if (greetings.length === 0 && starters.length === 0) return null;
  return {
    greetings,
    starters,
    generatedAt: new Date(nonce).toISOString(),
  };
}

export const WELCOME_MOOD_OPTIONS: Array<{
  id: WelcomeMood;
  label: string;
  iconKey: WelcomeIconKey;
}> = [
  { id: 'auto', label: 'Live', iconKey: 'sparkles' },
  { id: 'focused', label: 'Focus', iconKey: 'target' },
  { id: 'creative', label: 'Create', iconKey: 'lightbulb' },
  { id: 'momentum', label: 'Ship', iconKey: 'flame' },
  { id: 'relaxed', label: 'Calm', iconKey: 'coffee' },
];

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function getTimeBand(hour: number): DynamicWelcomeState['timeBand'] {
  if (hour >= 5 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 15) return 'midday';
  if (hour >= 15 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 22) return 'evening';
  return 'late-night';
}

function getSeasonLabel(monthIdx: number): string {
  if (monthIdx === 11 || monthIdx <= 1) return 'Winter';
  if (monthIdx <= 4) return 'Spring';
  if (monthIdx <= 7) return 'Summer';
  return 'Autumn';
}

function getYearPhase(monthIdx: number, dateOfMonth: number): DynamicWelcomeState['yearPhase'] {
  if (monthIdx === 11 && dateOfMonth >= 25) return 'year-end';
  if (monthIdx === 0 && dateOfMonth <= 7) return 'new-year';
  return 'regular';
}

function getDaysLeftInYear(now: Date): number {
  const end = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
  const diffMs = end.getTime() - now.getTime();
  return Math.max(0, Math.ceil(diffMs / 86_400_000));
}

const INTEREST_PATTERNS: Array<{
  key: string;
  regex: RegExp;
  trend: { label: string; prompt: string; iconKey: WelcomeIconKey };
}> = [
  {
    key: 'coding',
    regex: /\b(code|react|typescript|javascript|python|app|api|bug|build|dev|github|nextjs|vite|pwa|android|apk|vercel|firebase)\b/i,
    trend: {
      label: 'Dev & Build',
      prompt: 'Give me 3 high-impact ways to speed up and polish my current web or mobile app project.',
      iconKey: 'code',
    },
  },
  {
    key: 'ai',
    regex: /\b(ai|agent|gemini|llm|prompt|voice|vision|automation|jarvis|hania|model)\b/i,
    trend: {
      label: 'AI Trends',
      prompt: '/research What are the most practical AI agent and voice workflow updates right now?',
      iconKey: 'brain',
    },
  },
  {
    key: 'design',
    regex: /\b(ui|ux|design|glass|animation|css|tailwind|layout|mobile|theme|color)\b/i,
    trend: {
      label: 'UI Polish',
      prompt: 'Suggest modern frosted glass UI and micro-interaction upgrades that feel natural on mobile.',
      iconKey: 'sparkles',
    },
  },
  {
    key: 'business',
    regex: /\b(business|startup|marketing|sales|client|launch|growth|revenue|zantexa|product|saas)\b/i,
    trend: {
      label: 'Launch Strategy',
      prompt: 'Help me shape a crisp 7-day growth and launch plan with clear priorities.',
      iconKey: 'trending',
    },
  },
  {
    key: 'learning',
    regex: /\b(learn|study|course|book|explain|tutorial|research|news)\b/i,
    trend: {
      label: 'Deep Dive',
      prompt: '/research Summarize one emerging tech or productivity trend worth learning this week.',
      iconKey: 'compass',
    },
  },
  {
    key: 'planning',
    regex: /\b(plan|task|goal|schedule|routine|reminder|workout|habit|focus)\b/i,
    trend: {
      label: 'Daily Flow',
      prompt: 'Help me design a calm, high-focus schedule around my top priorities today.',
      iconKey: 'check-square',
    },
  },
];

export function detectUserInterests(
  recentConvTitles: string[],
  memoryTexts: string[],
): string[] {
  const combined = [...recentConvTitles.slice(0, 12), ...memoryTexts.slice(0, 20)].join(' ');
  if (!combined.trim()) return [];
  const hits: string[] = [];
  for (const item of INTEREST_PATTERNS) {
    if (item.regex.test(combined)) {
      hits.push(item.key);
    }
  }
  return hits;
}

export function buildDynamicWelcomeState(input: DynamicWelcomeInput): DynamicWelcomeState {
  const now = input.now;
  const hour = now.getHours();
  const dayIdx = now.getDay();
  const monthIdx = now.getMonth();
  const dateOfMonth = now.getDate();
  const year = now.getFullYear();

  const rawName = input.addressMeAs.trim();
  const withName = (base: string, suffix = '') => (rawName ? `${base}, ${rawName}${suffix}` : `${base}${suffix}`);
  const timeBand = getTimeBand(hour);
  const dayLabel = WEEKDAYS[dayIdx] ?? 'Today';
  const monthLabel = MONTHS[monthIdx] ?? 'This month';
  const seasonLabel = getSeasonLabel(monthIdx);
  const yearPhase = getYearPhase(monthIdx, dateOfMonth);
  const daysLeft = getDaysLeftInYear(now);
  const isWeekend = dayIdx === 0 || dayIdx === 6;
  const mood: WelcomeMood = input.mood ?? 'auto';
  const detectedInterests = detectUserInterests(
    [...input.recentConvTitles, ...(input.recentProjects ?? [])],
    input.memoryTexts,
  );
  const defaultSub =
    input.assistantId === 'hania'
      ? `Write or speak freely — ${input.assistantName} adapts to your day and context.`
      : `Ask anything, or hand ${input.assistantName} a goal to break down and execute.`;

  const dateBadge = `${monthLabel.slice(0, 3)} ${dateOfMonth} · ${dayLabel}`;
  const timeIcon: WelcomeIconKey =
    timeBand === 'dawn'
      ? 'sunrise'
      : timeBand === 'morning' || timeBand === 'midday'
        ? 'sun'
        : timeBand === 'afternoon'
          ? 'sunset'
          : 'moon';

  const greetings: DynamicGreetingSlide[] = [];

  // 1. Primary Mood / Winter / Time-aware lead slide
  if (mood === 'focused') {
    greetings.push({
      id: 'mood-focused',
      headline: withName('Deep focus mode'),
      subtitle: input.openTasksCount > 0
        ? `Pick one of your ${input.openTasksCount} open ${input.openTasksCount === 1 ? 'task' : 'tasks'} and knock it out cleanly.`
        : 'Clear the noise — pick one meaningful outcome for this session.',
      contextLabel: `${dateBadge} · Focus`,
      iconKey: 'target',
    });
  } else if (mood === 'creative') {
    greetings.push({
      id: 'mood-creative',
      headline: withName('Let’s build something bold'),
      subtitle: 'Brainstorm wild ideas, refine interfaces, or draft something unforgettable.',
      contextLabel: `${dateBadge} · Create`,
      iconKey: 'lightbulb',
    });
  } else if (mood === 'momentum') {
    greetings.push({
      id: 'mood-momentum',
      headline: withName('Ready to ship', '?'),
      subtitle: input.openTasksCount > 0
        ? `${input.openTasksCount} open ${input.openTasksCount === 1 ? 'item' : 'items'} waiting — let’s turn plans into finished work.`
        : 'Fast steps, zero friction. What are we moving across the finish line?',
      contextLabel: `${dateBadge} · Momentum`,
      iconKey: 'flame',
    });
  } else if (mood === 'relaxed') {
    greetings.push({
      id: 'mood-relaxed',
      headline: withName('Take it easy'),
      subtitle: 'Explore a curiosity, unwind with a quick chat, or organize thoughts gently.',
      contextLabel: `${dateBadge} · Calm`,
      iconKey: 'coffee',
    });
  } else if (input.winterEnabled && yearPhase === 'year-end') {
    greetings.push({
      id: 'winter-year-end',
      headline: withName('Warm wishes'),
      subtitle: daysLeft === 0
        ? `Final day of ${year} — reflect on wins or map out ${year + 1}.`
        : `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left in ${year} — wrap strong or dream up ${year + 1}.`,
      contextLabel: `Closing out ${year} · ${seasonLabel}`,
      iconKey: 'snowflake',
    });
  } else if (yearPhase === 'new-year') {
    greetings.push({
      id: 'new-year',
      headline: withName(`Happy ${year}`),
      subtitle: `A fresh ${monthLabel} canvas — set clear intentions or start your first big win.`,
      contextLabel: `New Year · ${dateBadge}`,
      iconKey: 'sparkles',
    });
  } else {
    const timeHeadline =
      timeBand === 'dawn'
        ? withName('Early spark')
        : timeBand === 'morning'
          ? withName('Good morning')
          : timeBand === 'midday'
            ? withName('Midday check-in')
            : timeBand === 'afternoon'
              ? withName('Good afternoon')
              : timeBand === 'evening'
                ? withName('Good evening')
                : withName('Late-night flow');
    greetings.push({
      id: `time-${timeBand}`,
      headline: timeHeadline,
      subtitle: defaultSub,
      contextLabel: dateBadge,
      iconKey: input.winterEnabled ? 'snowflake' : timeIcon,
    });
  }

  // 2. Task-aware slide (when user has real tasks)
  if (input.openTasksCount > 0) {
    greetings.push({
      id: 'tasks-open',
      headline: `${input.openTasksCount} ${input.openTasksCount === 1 ? 'task' : 'tasks'} in motion`,
      subtitle:
        input.completedTasksCount > 0
          ? `You’ve already cleared ${input.completedTasksCount} — want to prioritize what’s next?`
          : `Ready to tackle the highest-leverage item first with ${input.assistantName}?`,
      contextLabel: 'Workspace Tasks',
      iconKey: 'check-square',
    });
  }

  // 3. Day-of-week & Month/Season dynamic slide
  if (yearPhase === 'year-end') {
    greetings.push({
      id: 'year-end-plan',
      headline: `Hello ${year + 1}, let’s plan ahead`,
      subtitle: `Turn ${year}’s lessons into crisp goals before ${monthLabel} wraps up.`,
      contextLabel: `${daysLeft}d left in ${year}`,
      iconKey: 'calendar',
    });
  } else if (dayIdx === 1) {
    greetings.push({
      id: 'day-monday',
      headline: withName('Fresh Monday'),
      subtitle: 'Pick 3 weekly anchors now so the rest of the week runs smoothly.',
      contextLabel: 'New Week Reset',
      iconKey: 'calendar',
    });
  } else if (dayIdx === 5) {
    greetings.push({
      id: 'day-friday',
      headline: withName('Strong Friday finish'),
      subtitle: 'Wrap loose ends, log wins, and step into the weekend clear-headed.',
      contextLabel: 'Friday Wrap-Up',
      iconKey: 'flame',
    });
  } else if (isWeekend) {
    greetings.push({
      id: 'day-weekend',
      headline: withName(`${dayLabel} recharge`),
      subtitle: 'Tinker on passion projects, explore new ideas, or keep things light.',
      contextLabel: `${seasonLabel} Weekend`,
      iconKey: 'coffee',
    });
  } else {
    greetings.push({
      id: 'day-midweek',
      headline: withName('Keep the momentum'),
      subtitle: `${dayLabel} in ${monthLabel} is prime time to finish one meaningful milestone.`,
      contextLabel: `${seasonLabel} · ${dayLabel}`,
      iconKey: 'trending',
    });
  }

  // 4. Work / Interest-aware slide (if real workspace titles/memories match)
  const latestConv = input.recentConvTitles.find((t) => t.trim().length > 2 && !/^new chat$/i.test(t.trim()));
  if (latestConv) {
    const shortTopic = latestConv.length > 32 ? `${latestConv.slice(0, 30).trim()}…` : latestConv;
    greetings.push({
      id: 'recent-work',
      headline: `Picking up right where you left off`,
      subtitle: `Continue “${shortTopic}” or pivot to something completely new.`,
      contextLabel: 'Recent Work',
      iconKey: 'compass',
    });
  } else if (detectedInterests.includes('coding')) {
    greetings.push({
      id: 'interest-coding',
      headline: withName('What are we shipping', '?'),
      subtitle: 'Architect features, squash tricky bugs, or polish the final pixel.',
      contextLabel: 'Builder Mode',
      iconKey: 'code',
    });
  }

  // 5. Trend & Interest Chips (personalized first, rounded with universal live trends)
  const trends: DynamicTrendChip[] = [];
  const usedKeys = new Set<string>();
  for (const key of detectedInterests) {
    const match = INTEREST_PATTERNS.find((p) => p.key === key);
    if (match && trends.length < 4) {
      usedKeys.add(key);
      trends.push({
        id: `trend-${key}`,
        label: match.trend.label,
        prompt: match.trend.prompt,
        iconKey: match.trend.iconKey,
        isPersonalized: true,
      });
    }
  }
  const fallbackTrends: Array<DynamicTrendChip & { key: string }> = [
    {
      key: 'ai',
      id: 'trend-ai-default',
      label: 'AI Trends',
      prompt: '/research What are the top AI and tech breakthroughs making waves right now?',
      iconKey: 'brain',
      isPersonalized: false,
    },
    {
      key: 'year',
      id: yearPhase === 'year-end' ? 'trend-next-year' : 'trend-weekly',
      label: yearPhase === 'year-end' ? `${year + 1} Goals` : 'Focus Plan',
      prompt:
        yearPhase === 'year-end'
          ? `/plan Build a sharp, realistic roadmap for my top goals heading into ${year + 1}.`
          : '/plan Help me plan my top 3 priorities for today with clear time blocks.',
      iconKey: 'calendar',
      isPersonalized: false,
    },
    {
      key: 'coding',
      id: 'trend-code-default',
      label: 'Build Faster',
      prompt: 'Suggest a smart automation or UI upgrade that saves time every day.',
      iconKey: 'code',
      isPersonalized: false,
    },
    {
      key: 'creative',
      id: 'trend-creative-default',
      label: 'Fresh Ideas',
      prompt: '/brainstorm Give me 5 fresh, practical project ideas worth exploring this month.',
      iconKey: 'lightbulb',
      isPersonalized: false,
    },
  ];
  for (const ft of fallbackTrends) {
    if (trends.length >= 4) break;
    if (usedKeys.has(ft.key)) continue;
    trends.push({
      id: ft.id,
      label: ft.label,
      prompt: ft.prompt,
      iconKey: ft.iconKey,
      isPersonalized: ft.isPersonalized,
    });
  }

  // 6. Contextual Starter Cards (4 crisp, dynamic cards)
  const starters: DynamicStarterCard[] = [];
  if (input.openTasksCount > 0) {
    starters.push({
      id: 'starter-tasks',
      label: 'Prioritize tasks',
      prompt: `I have ${input.openTasksCount} open tasks. Help me order them by impact and tackle the first one in 25 minutes.`,
      iconKey: 'check-square',
      badge: `${input.openTasksCount} open`,
    });
  } else {
    starters.push({
      id: 'starter-plan',
      label: yearPhase === 'year-end' ? `Plan ${year + 1}` : 'Plan my day',
      prompt:
        yearPhase === 'year-end'
          ? `/plan Help me reflect on ${year} and outline clear, achievable priorities for ${year + 1}.`
          : 'Help me plan a focused, balanced schedule for the rest of today with clear priorities.',
      iconKey: 'calendar',
    });
  }

  if (detectedInterests.includes('coding')) {
    starters.push({
      id: 'starter-code',
      label: 'Code & fix',
      prompt: '/code Help me architect or debug my next feature with clean, production-ready code.',
      iconKey: 'code',
      badge: 'For you',
    });
  } else {
    starters.push({
      id: 'starter-research',
      label: 'Latest trends',
      prompt: '/research What are the most interesting tech and AI updates today in plain English?',
      iconKey: 'trending',
      badge: 'Live',
    });
  }

  starters.push({
    id: 'starter-draft',
    label: 'Draft & polish',
    prompt: 'Help me write a crisp, confident message or update. Ask who it is for and the goal first.',
    iconKey: 'sparkles',
  });

  starters.push({
    id: 'starter-brainstorm',
    label: mood === 'relaxed' ? 'Learn something' : 'Brainstorm ideas',
    prompt:
      mood === 'relaxed'
        ? 'Teach me one fascinating concept in science, tech, or design in under 5 short bullets.'
        : '/brainstorm Generate 5 practical, creative ideas tailored to my interests.',
    iconKey: mood === 'relaxed' ? 'compass' : 'lightbulb',
  });

  return {
    timeBand,
    dayLabel,
    seasonLabel,
    yearPhase,
    detectedInterests,
    greetings,
    trends,
    starters,
  };
}
