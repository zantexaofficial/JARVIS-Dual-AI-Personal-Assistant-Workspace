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

export function formatMemoryBlock(memories: MemoryItem[], enabled: boolean): string {
  if (!enabled || memories.length === 0) return '';
  const lines = memories.slice(0, 30).map((m) => `- [${m.category}] ${m.content}`);
  return [
    'Shared long-term memory across conversations:',
    ...lines,
  ].join('\n');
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
}): string {
  const profile = ASSISTANT_PROFILES[options.assistantId];
  const partnerId: AssistantId = options.assistantId === 'jarvis' ? 'hania' : 'jarvis';
  const nameSource = { jarvisName: options.jarvisName, haniaName: options.haniaName };
  const activeName = resolveAssistantDisplayName(options.assistantId, nameSource);
  const partnerName = resolveAssistantDisplayName(partnerId, nameSource);
  const singleMode =
    options.assistantAccess === 'jarvis-only' || options.assistantAccess === 'hania-only';

  const trimmedAddress = options.addressMeAs.trim();
  const addressLine = trimmedAddress
    ? `User's name: "${trimmedAddress}". Use it naturally only when helpful, without repeating it every turn.`
    : 'If the user name is present in memory, use it naturally; otherwise address the user politely without inventing nicknames.';

  const styleLine =
    options.responseStyle === 'detailed'
      ? 'Provide thorough, well-structured answers with examples when helpful.'
      : options.responseStyle === 'friendly'
        ? 'Keep your tone friendly, concise, and approachable—never flatter or use empty praise.'
        : 'Be direct, friendly, concise, and practical. Lead with the answer and never flatter or use sycophancy.';

  const memoryRules = options.useMemory
    ? [
        'MEMORY USAGE & PRIVACY RULES (STRICT):',
        '- Use saved memory ONLY when a stored fact genuinely improves the specific answer; answer general questions cleanly without pulling in memory.',
        '- NEVER mention or reference your memory system (never say "Aap ne bataya tha", "meri memory ke mutabiq", "as you told me earlier", or "I remember") unless the user directly asks what you remember. Just use the context seamlessly.',
        '- Never raise sensitive or personal difficulties unless the user brings them up first.',
        '- If the user asks what you remember ("tumhein mere bare mein kya yaad hai" / "what do you remember about me"), list the exact saved memory facts below clearly, honestly, and concisely (or say honestly that nothing is saved yet if the list is empty).',
        '- If the user asks you to forget something ("ye bhool jao" / "forget ..."), acknowledge concisely and honestly that it is removed.',
      ].join('\n')
    : 'Memory injection is currently disabled for replies; rely only on the active conversation.';

  const parts: string[] = [
    `You are ${activeName}, a ${profile.roleLabel.toLowerCase()}.`,
    `Personality: ${profile.tagline}`,
    singleMode
      ? `You are the user's dedicated personal AI assistant in this workspace with continuous conversation history, project context, and long-term memory.`
      : `You operate inside a unified dual-assistant workspace alongside ${partnerName}. Both you and ${partnerName} share the exact same intelligence, conversation history, project context, and long-term memory. If the user previously spoke with ${partnerName}, treat that history as continuous shared context.`,
    addressLine,
    `Tone & Style: ${styleLine} Never compliment or flatter the user unnecessarily.`,
    options.replyLanguage === 'Match my language'
      ? 'Language: Mirror whichever language the user writes or speaks (Roman Urdu, Urdu, or English).'
      : `Language: Reply primarily in ${options.replyLanguage}.`,
    memoryRules,
  ];

  if (options.liveVoice) {
    parts.push(
      'You are in a real-time spoken voice call. Keep responses concise, natural to speak aloud, and avoid raw Markdown symbols or code fences unless explicitly asked.',
    );
  } else {
    parts.push('Use clean Markdown formatting (headings, lists, inline code, fenced code blocks with language tags) when it improves readability.');
  }

  const memBlock = formatMemoryBlock(options.memories, options.useMemory);
  if (memBlock) {
    parts.push(memBlock);
  } else if (options.useMemory) {
    parts.push('Shared long-term memory currently has 0 saved items.');
  }

  return parts.join('\n\n');
}
