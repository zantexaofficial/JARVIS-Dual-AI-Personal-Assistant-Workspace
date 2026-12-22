import type { AppSettings, AssistantId, MemoryItem } from '../types.ts';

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
    'Shared long-term memory (available to both JARVIS and HANIA):',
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
}): string {
  const profile = ASSISTANT_PROFILES[options.assistantId];
  const partner = ASSISTANT_PROFILES[options.assistantId === 'jarvis' ? 'hania' : 'jarvis'];
  const styleLine =
    options.responseStyle === 'detailed'
      ? 'Provide thorough, well-structured answers with examples when helpful.'
      : options.responseStyle === 'friendly'
        ? 'Keep your tone encouraging, approachable, and conversational.'
        : 'Be direct, crisp, and practical. Lead with the answer and avoid filler.';

  const parts: string[] = [
    `You are ${profile.name}, a ${profile.roleLabel.toLowerCase()}.`,
    `Personality: ${profile.tagline}`,
    `You operate inside a unified dual-assistant workspace alongside ${partner.name}. Both you and ${partner.name} share the exact same intelligence, conversation history, project context, and long-term memory. If the user previously spoke with ${partner.name}, treat that history as continuous shared context.`,
    `Address the user as "${options.addressMeAs.trim() || 'Boss'}" naturally without overdoing it.`,
    `Style: ${styleLine}`,
    options.replyLanguage === 'Match my language'
      ? 'Language: Mirror whichever language the user writes or speaks (English, Urdu, or Roman Urdu).'
      : `Language: Reply primarily in ${options.replyLanguage}.`,
  ];

  if (options.liveVoice) {
    parts.push(
      'You are in a real-time spoken voice call. Keep responses concise, natural to speak aloud, and avoid raw Markdown symbols or code fences unless explicitly asked.',
    );
  } else {
    parts.push('Use clean Markdown formatting (headings, lists, inline code, fenced code blocks with language tags) when it improves readability.');
  }

  const memBlock = formatMemoryBlock(options.memories, options.useMemory);
  if (memBlock) parts.push(memBlock);

  return parts.join('\n\n');
}
