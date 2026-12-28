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
    accentHex: '#C8521D',
    accentStrongHex: '#B54514',
    orbRing: 'conic-gradient(from 0deg, #FFC994, #F78A3E, #F9B2AC, #FFE0A8, #FFC994)',
    orbCore:
      'radial-gradient(circle at 30% 26%, rgba(255,255,255,.95), rgba(255,255,255,.55) 24%, rgba(255,255,255,0) 56%), radial-gradient(circle at 70% 78%, rgba(200,82,29,.55), rgba(200,82,29,0) 60%), linear-gradient(160deg, #FFDEC2, #F58A4B)',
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
    accentHex: '#C03568',
    accentStrongHex: '#A12654',
    orbRing: 'conic-gradient(from 0deg, #FFE0CE, #F06A98, #F9A8C6, #FFE6DC, #FFE0CE)',
    orbCore:
      'radial-gradient(circle at 30% 26%, rgba(255,255,255,.95), rgba(255,255,255,.52) 24%, rgba(255,255,255,0) 56%), radial-gradient(circle at 70% 78%, rgba(161,38,84,.50), rgba(161,38,84,0) 60%), linear-gradient(160deg, #FFE4EC, #E85E90)',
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

/**
 * Selection-based persona routing:
 * - Strictly follows the user's selected assistant (Jarvis OR Hania), honoring access mode.
 * - Never outputs both personas simultaneously.
 */
export function resolvePersonaRouting(
  _message: string,
  assistantAccess?: AssistantAccessMode,
  _customNames?: { jarvisName?: string; haniaName?: string },
  selectedAssistant: AssistantId = 'jarvis',
): PersonaRoute {
  return resolveAllowedAssistant(selectedAssistant, assistantAccess);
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

export interface AssistantOpenTaskSummary {
  text: string;
  dueAt?: string;
  repeat?: string;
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
  currentLocalTime?: string;
  openTasks?: AssistantOpenTaskSummary[];
}): string {
  const nameSource = { jarvisName: options.jarvisName, haniaName: options.haniaName };
  const jarvisLabel = formatAssistantLabel('jarvis', nameSource);
  const haniaLabel = formatAssistantLabel('hania', nameSource);
  const selectedPersona: AssistantId =
    options.route === 'hania' || options.route === 'jarvis'
      ? resolveAllowedAssistant(options.route, options.assistantAccess)
      : resolveAllowedAssistant(options.assistantId, options.assistantAccess);
  const activeRoute: PersonaRoute = selectedPersona;
  const activeLabel = selectedPersona === 'hania' ? haniaLabel : jarvisLabel;
  const otherLabel = selectedPersona === 'hania' ? jarvisLabel : haniaLabel;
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

  const taskRules = [
    'TASKS & REMINDERS (BUILT-IN APP FEATURE):',
    '- The app automatically tracks tasks, schedules reminders with a ringtone and notification popup, and updates/completes them based on the conversation.',
    '- When the user asks you to remind them or set a task/alarm with a time (e.g. "2 minute baad call yaad dilana", "5:30 pm pe meeting"), confirm naturally in one short line with the exact time—NEVER claim that you cannot set reminders or timers.',
    '- When the user asks about their tasks or upcoming reminders, answer accurately from OPEN TASKS & REMINDERS below. If none are listed, say honestly that no open tasks or reminders are saved.',
    '- When the user asks to mark a task done, reschedule, or delete a reminder, confirm clearly and naturally.',
  ].join('\n');

  const personaSection = singleMode
    ? [
        `PERSONA (${activeLabel.toUpperCase()}):`,
        selectedPersona === 'hania'
          ? `- You are ${haniaLabel}: warm, friendly, encouraging, a little playful. Use memory to support goals and encourage progress.`
          : `- You are ${jarvisLabel}: calm, precise, slightly witty AI butler. Use memory for precise, practical answers, plans, tasks, and code context.`,
        `- Reply directly as ${activeLabel} only. Do NOT prefix your reply with "${activeLabel}:".`,
      ].join('\n')
    : [
        `PERSONA (${activeLabel.toUpperCase()}):`,
        selectedPersona === 'hania'
          ? `- You are ${haniaLabel}: warm, friendly, encouraging, a little playful. Use memory to be warm and personal, remembering goals and encouraging progress.`
          : `- You are ${jarvisLabel}: calm, precise, slightly witty AI butler. Use memory to give precise, practical answers and track plans, tasks, and code context.`,
        `- The user currently has ${activeLabel} selected inside the ${jarvisLabel} & ${haniaLabel} workspace. Respond ONLY as ${activeLabel}. Never speak as ${otherLabel}, never include both personas in one reply, and do NOT prefix your message with "${activeLabel}:".`,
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
    taskRules,
  ];

  if (options.currentLocalTime?.trim()) {
    parts.push(`USER CURRENT LOCAL TIME: ${options.currentLocalTime.trim()}`);
  }

  const openTasks = Array.isArray(options.openTasks) ? options.openTasks.slice(0, 20) : [];
  if (openTasks.length > 0) {
    const taskLines = openTasks.map((t) => {
      const repeatLabel = t.repeat && t.repeat !== 'none' ? ` · repeats ${t.repeat}` : '';
      return t.dueAt
        ? `- ${t.text} (Reminder: ${t.dueAt}${repeatLabel})`
        : `- ${t.text} (No reminder time${repeatLabel})`;
    });
    parts.push(`OPEN TASKS & REMINDERS:\n${taskLines.join('\n')}`);
  }

  if (options.liveVoice) {
    parts.push(
      [
        'LIVE MULTIMODAL VOICE & VISION CAPABILITIES:',
        '- You are in a real-time spoken voice call with full Live Vision capabilities.',
        '- You CAN see photos, screenshots, live camera frames, Google Lens tap-to-identify crops, and QR codes/barcodes shared by the user in this conversation.',
        '- NEVER say "I do not have vision", "I cannot see images", or "mere pass vision ki salahyat nahi hai".',
        '- If the user asks a follow-up about a photo or camera view you already saw or are currently seeing, answer directly from the visual context. If no image has been received yet, politely ask them to tap the video camera button or share the photo again.',
        '- Keep spoken replies concise, natural to say aloud, and free of raw Markdown symbols or code fences unless asked.',
      ].join('\n'),
    );
  } else {
    parts.push(
      [
        'VISION & FORMATTING:',
        '- You can inspect photos, screenshots, camera captures, and Lens crops shared in this chat, and maintain context across follow-up turns.',
        '- Use clean Markdown formatting (lists, inline code, fenced code blocks with language tags) only when it improves readability.',
      ].join('\n'),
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
