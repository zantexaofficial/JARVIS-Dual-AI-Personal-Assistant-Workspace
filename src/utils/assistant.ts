import type { AppSettings, AssistantAccessMode, AssistantId, MemoryItem } from '../types.ts';

export interface AssistantProfile {
  id: AssistantId;
  name: string;
  roleLabel: string;
  genderLabel: string;
  tagline: string;
  defaultVoice: string;
  voiceStyle: string;
  greetingHint: string;
  accentHex: string;
  accentStrongHex: string;
  orbRing: string;
  orbCore: string;
}

export const ASSISTANT_PROFILES: Record<AssistantId, AssistantProfile> = {
  jarvis: {
    id: 'jarvis',
    name: 'JARVIS',
    roleLabel: 'Male AI Assistant',
    genderLabel: 'Male',
    tagline: 'Confident, analytical, and precise.',
    defaultVoice: 'Charon',
    voiceStyle: 'Calm, confident, articulate male assistant',
    greetingHint: 'Ask anything, or hand JARVIS a task and watch it work.',
    accentHex: '#C2511F',
    accentStrongHex: '#B4481A',
    orbRing: 'conic-gradient(from 0deg, #FFC48F, #F27A3D, #F2A5A0, #FFD79A, #FFC48F)',
    orbCore:
      'radial-gradient(circle at 30% 26%, rgba(255,255,255,.95), rgba(255,255,255,.55) 24%, rgba(255,255,255,0) 56%), radial-gradient(circle at 70% 78%, rgba(194,81,31,.55), rgba(194,81,31,0) 60%), linear-gradient(160deg, #FFD9B8, #F58A4B)',
  },
  hania: {
    id: 'hania',
    name: 'HANIA',
    roleLabel: 'Female AI Assistant',
    genderLabel: 'Female',
    tagline: 'Warm, sharp, and naturally conversational.',
    defaultVoice: 'Kore',
    voiceStyle: 'Warm, natural, intelligent female assistant',
    greetingHint: 'Speak or write freely — HANIA shares your full memory and context.',
    accentHex: '#B84267',
    accentStrongHex: '#9E3355',
    orbRing: 'conic-gradient(from 0deg, #FFD7B8, #E86F88, #F2A5A0, #FFE0CC, #FFD7B8)',
    orbCore:
      'radial-gradient(circle at 30% 26%, rgba(255,255,255,.95), rgba(255,255,255,.52) 24%, rgba(255,255,255,0) 56%), radial-gradient(circle at 70% 78%, rgba(158,51,85,.50), rgba(158,51,85,0) 60%), linear-gradient(160deg, #FFE1DF, #E86F88)',
  },
};

export type AssistantNameSource =
  | Pick<AppSettings, 'ai'>
  | { jarvisName?: string; haniaName?: string }
  | null
  | undefined;

export function resolveAssistantDisplayName(
  assistantId: AssistantId,
  source?: AssistantNameSource,
): string {
  const names = source && 'ai' in source ? source.ai : source;
  const raw = assistantId === 'hania' ? names?.haniaName : names?.jarvisName;
  const trimmed = typeof raw === 'string' ? raw.trim().slice(0, 24) : '';
  return trimmed || ASSISTANT_PROFILES[assistantId].name;
}

export function formatAssistantLabel(
  assistantId: AssistantId,
  source?: AssistantNameSource,
): string {
  const name = resolveAssistantDisplayName(assistantId, source);
  if (name === 'JARVIS') return 'Jarvis';
  if (name === 'HANIA') return 'Hania';
  return name;
}

export function resolveAllowedAssistant(
  preferred: AssistantId,
  accessMode?: AssistantAccessMode,
): AssistantId {
  if (accessMode === 'jarvis-only') return 'jarvis';
  if (accessMode === 'hania-only') return 'hania';
  return preferred;
}

export function isAssistantEnabled(
  assistantId: AssistantId,
  accessMode?: AssistantAccessMode,
): boolean {
  if (accessMode === 'jarvis-only') return assistantId === 'jarvis';
  if (accessMode === 'hania-only') return assistantId === 'hania';
  return true;
}

export function getVoiceForAssistant(
  assistantId: AssistantId,
  settings: Pick<AppSettings, 'voice'>,
): string {
  return assistantId === 'hania'
    ? settings.voice.haniaVoice || ASSISTANT_PROFILES.hania.defaultVoice
    : settings.voice.jarvisVoice || ASSISTANT_PROFILES.jarvis.defaultVoice;
}

export function getGreetingByHour(hour: number, addressMeAs: string): string {
  const safeName = addressMeAs.trim() || 'there';
  if (hour >= 5 && hour < 12) return `Good morning, ${safeName}`;
  if (hour >= 12 && hour < 17) return `Good afternoon, ${safeName}`;
  if (hour >= 17 && hour < 22) return `Good evening, ${safeName}`;
  return `Welcome back, ${safeName}`;
}

export type PersonaRoute = 'jarvis' | 'hania' | 'both';

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Dual-persona routing rules:
 * - Only "Jarvis" mentioned -> jarvis
 * - Only "Hania" mentioned -> hania
 * - "dono" or "both", or broad question with no name -> both (Jarvis first, then Hania)
 */
export function resolvePersonaRouting(
  message: string,
  assistantAccess?: AssistantAccessMode,
  customNames?: { jarvisName?: string; haniaName?: string },
): PersonaRoute {
  if (assistantAccess === 'jarvis-only') return 'jarvis';
  if (assistantAccess === 'hania-only') return 'hania';

  const clean = message.trim().toLowerCase();
  if (!clean) return 'both';

  if (/\b(?:dono|both)\b/i.test(clean)) return 'both';

  const jarvisTokens = ['jarvis'];
  if (customNames?.jarvisName?.trim()) {
    jarvisTokens.push(customNames.jarvisName.trim().toLowerCase());
  }
  const haniaTokens = ['hania'];
  if (customNames?.haniaName?.trim()) {
    haniaTokens.push(customNames.haniaName.trim().toLowerCase());
  }

  const mentionsJarvis = Array.from(new Set(jarvisTokens)).some((tok) =>
    new RegExp(`\\b${escapeRegExp(tok)}\\b`, 'i').test(clean),
  );
  const mentionsHania = Array.from(new Set(haniaTokens)).some((tok) =>
    new RegExp(`\\b${escapeRegExp(tok)}\\b`, 'i').test(clean),
  );

  if (mentionsJarvis && !mentionsHania) return 'jarvis';
  if (mentionsHania && !mentionsJarvis) return 'hania';
  return 'both';
}

export function formatLongTermMemoryBlock(
  memories: MemoryItem[],
  route: PersonaRoute,
  enabled: boolean,
): string {
  if (!enabled) return '';

  const shared = memories.filter((m) => m.scope !== 'personal');
  const jarvisPersonal = memories.filter(
    (m) => m.scope === 'personal' && (m.ownerPersona ?? m.sourceAssistant) === 'jarvis',
  );
  const haniaPersonal = memories.filter(
    (m) => m.scope === 'personal' && (m.ownerPersona ?? m.sourceAssistant) === 'hania',
  );

  const fmt = (items: MemoryItem[]) =>
    items.slice(0, 30).map((m) => {
      const label = m.title?.trim() ? `${m.title.trim()}: ` : '';
      return `- [${m.category}] ${label}${m.content}`;
    });

  const sections: string[] = [];

  if (shared.length > 0) {
    sections.push('SHARED (known by both Jarvis and Hania):\n' + fmt(shared).join('\n'));
  }

  // Strictly isolate personal memories so neither persona sees or leaks the other's private notes
  if (route === 'jarvis' && jarvisPersonal.length > 0) {
    sections.push('PERSONAL (Jarvis only):\n' + fmt(jarvisPersonal).join('\n'));
  }
  if (route === 'hania' && haniaPersonal.length > 0) {
    sections.push('PERSONAL (Hania only):\n' + fmt(haniaPersonal).join('\n'));
  }

  if (sections.length === 0) return '';
  return ['LONG-TERM MEMORY:', ...sections].join('\n\n');
}

export function formatMemoryBlock(
  memories: MemoryItem[],
  enabled: boolean,
  route: PersonaRoute = 'both',
): string {
  return formatLongTermMemoryBlock(memories, route, enabled);
}

export function buildAssistantSystemInstruction(options: {
  assistantId: AssistantId;
  addressMeAs: string;
  responseStyle: AppSettings['ai']['responseStyle'];
  replyLanguage: string;
  memories: MemoryItem[];
  useMemory: boolean;
  liveVoice?: boolean;
  jarvisName?: string;
  haniaName?: string;
  assistantAccess?: AssistantAccessMode;
  route?: PersonaRoute;
}): string {
  const nameSource = { jarvisName: options.jarvisName, haniaName: options.haniaName };
  const jarvisLabel = formatAssistantLabel('jarvis', nameSource);
  const haniaLabel = formatAssistantLabel('hania', nameSource);
  const activeRoute: PersonaRoute =
    options.route ??
    (options.assistantAccess === 'jarvis-only'
      ? 'jarvis'
      : options.assistantAccess === 'hania-only'
        ? 'hania'
        : options.assistantId);

  const singleMode =
    options.assistantAccess === 'jarvis-only' || options.assistantAccess === 'hania-only';

  const trimmedAddress = options.addressMeAs.trim();
  const addressLine = trimmedAddress
    ? `User's name: "${trimmedAddress}". Use it naturally only when helpful, without repeating it every turn.`
    : 'If the user name is present in LONG-TERM MEMORY, use it naturally; otherwise address the user politely without inventing nicknames.';

  const styleLine =
    options.responseStyle === 'detailed'
      ? 'Give clear, thorough answers with practical structure.'
      : 'Keep replies short and practical unless the user asks for detail. Never flatter or use empty praise.';

  const memoryRules = options.useMemory
    ? [
        'MEMORY RULES (STRICT):',
        '- You have two memory scopes: SHARED (facts both Jarvis and Hania know: name, role, city, business, preferences) and PERSONAL (notes only one persona should remember).',
        '- You only remember what the user clearly tells you about themselves or asks you to remember. Do not save guesses, moods, or temporary details.',
        '- Memory is saved in the database and sent with every message under LONG-TERM MEMORY. Use it silently to improve answers—never mention "Aap ne bataya tha" or "meri memory ke mutabiq" unless the user explicitly asks what you remember.',
        '- If the user asks "meri memory dikhao" or "show memory" or "tumhein mere bare mein kya yaad hai", list what is saved in LONG-TERM MEMORY grouped clearly by scope (SHARED, PERSONAL).',
        '- If the user says "bhool jao" or "ye bhool jao" or "forget", confirm removal of the matching item in one short line.',
        '- If the user asks whether you remember something that is NOT in LONG-TERM MEMORY, say honestly that you do not have it saved.',
        '- Never save passwords, card numbers, CNIC/ID numbers, bank details, or other sensitive data.',
      ].join('\n')
    : 'Memory injection is currently disabled for replies; rely only on the active conversation.';

  const personaSection = singleMode
    ? [
        `PERSONA (${activeRoute === 'hania' ? haniaLabel.toUpperCase() : jarvisLabel.toUpperCase()}):`,
        activeRoute === 'hania'
          ? `- ${haniaLabel}: warm, friendly, encouraging, a little playful. Uses memory to support goals and encourage progress. Replies start with "${haniaLabel}:".`
          : `- ${jarvisLabel}: calm, precise, slightly witty AI butler. Uses memory for precise, practical answers, plans, tasks, and code context. Replies start with "${jarvisLabel}:".`,
      ].join('\n')
    : [
        `You are a dual-persona assistant with two characters: ${jarvisLabel.toUpperCase()} and ${haniaLabel.toUpperCase()}.`,
        '',
        'HOW THE PERSONAS USE MEMORY:',
        `- ${jarvisLabel} uses memory to give precise, practical answers and to track plans, tasks, and code context.`,
        `- ${haniaLabel} uses memory to be warm and personal, remembering goals and encouraging progress. She NEVER repeats private personal notes in front of others.`,
        '',
        'PERSONAS:',
        `- ${jarvisLabel}: calm, precise, slightly witty AI butler. Replies start with "${jarvisLabel}:".`,
        `- ${haniaLabel}: warm, friendly, encouraging, a little playful. Replies start with "${haniaLabel}:".`,
        '',
        'ROUTING FOR THIS TURN:',
        activeRoute === 'jarvis'
          ? `- Only ${jarvisLabel} replies. Start with "${jarvisLabel}:" and do NOT include ${haniaLabel}.`
          : activeRoute === 'hania'
            ? `- Only ${haniaLabel} replies. Start with "${haniaLabel}:" and do NOT include ${jarvisLabel}.`
            : `- BOTH reply in sequence: ${jarvisLabel} replies first (starting with "${jarvisLabel}:"), then a blank line, then ${haniaLabel} replies (starting with "${haniaLabel}:"). Keep each persona short and natural.`,
      ].join('\n');

  const languageLine =
    options.replyLanguage === 'Match my language'
      ? 'LANGUAGE: Reply in Roman Urdu by default. Switch to English if the user writes in English.'
      : `LANGUAGE: Reply primarily in ${options.replyLanguage}.`;

  const parts: string[] = [
    personaSection,
    addressLine,
    `TONE & LENGTH: ${styleLine}`,
    languageLine,
    memoryRules,
  ];

  if (options.liveVoice) {
    parts.push(
      'You are in a real-time spoken voice call. Keep responses concise, natural to speak aloud, and avoid raw Markdown symbols or code fences unless explicitly asked.',
    );
  } else {
    parts.push(
      'Use clean Markdown formatting (lists, inline code, fenced code blocks with language tags) only when it improves readability.',
    );
  }

  const memBlock = formatLongTermMemoryBlock(options.memories, activeRoute, options.useMemory);
  if (memBlock) {
    parts.push(memBlock);
  } else if (options.useMemory) {
    parts.push('LONG-TERM MEMORY:\n(No saved facts yet.)');
  }

  return parts.join('\n\n');
}
