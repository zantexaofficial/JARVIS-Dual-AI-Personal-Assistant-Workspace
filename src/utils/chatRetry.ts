import type { ChatAttachment, ChatMessage, Conversation } from '../types.ts';

export interface FailedRequestSnapshot {
  convId: string;
  promptText: string;
  via: 'typed' | 'voice';
  attachments?: ChatAttachment[];
  assistantMsgId?: string;
}

export interface RetryResolution {
  convId: string;
  promptText: string;
  via: 'typed' | 'voice';
  attachments?: ChatAttachment[];
  assistantMsgId?: string;
}

export function resolveRetryTarget(
  conversations: Conversation[],
  activeConversationId: string,
  failedAssistantMsgId?: string,
  fallbackSnapshot?: FailedRequestSnapshot | null,
): RetryResolution | null {
  if (failedAssistantMsgId) {
    for (const conv of conversations) {
      const idx = conv.messages.findIndex((m) => m.id === failedAssistantMsgId);
      if (idx >= 0) {
        for (let i = idx - 1; i >= 0; i--) {
          const msg = conv.messages[i];
          if (msg.role === 'user') {
            return {
              convId: conv.id,
              promptText: msg.content || 'Describe or help with the attached image.',
              via: msg.via ?? 'typed',
              attachments: msg.attachments,
              assistantMsgId: failedAssistantMsgId,
            };
          }
        }
      }
    }
  }

  const activeConv = conversations.find((c) => c.id === activeConversationId);
  if (activeConv) {
    for (let i = activeConv.messages.length - 1; i >= 0; i--) {
      const msg = activeConv.messages[i];
      if (msg.role === 'user') {
        const trailingAssistant = [...activeConv.messages.slice(i + 1)]
          .reverse()
          .find((m) => m.role === 'assistant');
        return {
          convId: activeConv.id,
          promptText: msg.content || 'Describe or help with the attached image.',
          via: msg.via ?? 'typed',
          attachments: msg.attachments,
          assistantMsgId: trailingAssistant?.id,
        };
      }
    }
  }

  if (fallbackSnapshot) {
    return {
      convId: fallbackSnapshot.convId,
      promptText: fallbackSnapshot.promptText,
      via: fallbackSnapshot.via,
      attachments: fallbackSnapshot.attachments,
      assistantMsgId: fallbackSnapshot.assistantMsgId,
    };
  }

  return null;
}

export function removeFailedAssistantTurn(
  messages: ChatMessage[],
  failedAssistantMsgId?: string,
): ChatMessage[] {
  if (failedAssistantMsgId) {
    return messages.filter((m) => m.id !== failedAssistantMsgId);
  }
  const lastUserIdx = [...messages].map((m) => m.role).lastIndexOf('user');
  if (lastUserIdx >= 0) {
    return messages.slice(0, lastUserIdx + 1);
  }
  return messages;
}

export function generateSmartChatTitle(promptText: string): string {
  const stripped = promptText
    .replace(/^(?:(?:hey|hi|hello|suno|bhai|yaar|jarvis|hania|please|can you|could you|help me with|mujhe|mujhe batao|is me)\b[:,\s]*)+/gi, '')
    .replace(/[\n\r]+/g, ' ')
    .trim();
  const cleaned = stripped || promptText.trim();
  if (!cleaned) return 'New Chat';
  const words = cleaned.split(/\s+/);
  const titleWords = words.slice(0, 5);
  let title = titleWords.join(' ');
  if (words.length > 5) title += '...';
  return title.charAt(0).toUpperCase() + title.slice(1);
}

export function isTransientNetworkError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const rawMsg = error instanceof Error ? error.message : String(error);
  const lower = `${code} ${rawMsg}`.toLowerCase();
  return (
    code === 'unavailable' ||
    lower.includes('code=unavailable') ||
    lower.includes('the operation could not be completed') ||
    lower.includes('could not reach cloud firestore') ||
    lower.includes('the client is offline') ||
    lower.includes('network timeout') ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('you are offline')
  );
}

export function cleanErrorMessage(error: unknown): string {
  let rawMsg = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(rawMsg);
    if (parsed && typeof parsed.error === 'string') {
      rawMsg = parsed.error;
    } else if (parsed && typeof parsed.message === 'string') {
      rawMsg = parsed.message;
    }
  } catch {
    // not json
  }
  const lower = rawMsg.toLowerCase();
  if (isTransientNetworkError(error) || lower.includes('offline')) {
    return 'You are offline — cached workspace active.';
  }
  if (
    lower.includes('permission_denied') ||
    lower.includes('permission-denied') ||
    lower.includes('missing or insufficient permissions')
  ) {
    return 'Access restricted or session expired. Please sign in again.';
  }
  if (rawMsg.length > 90 || rawMsg.startsWith('{') || rawMsg.includes('authInfo')) {
    return 'A cloud operation failed. Please check your network and retry.';
  }
  return rawMsg;
}


