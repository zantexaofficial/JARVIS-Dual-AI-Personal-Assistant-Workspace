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
