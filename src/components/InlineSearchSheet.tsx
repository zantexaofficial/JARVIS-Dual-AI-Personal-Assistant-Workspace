import React, { useMemo } from 'react';
import { Clock, Pin, Plus, Search, X } from 'lucide-react';
import type { Conversation } from '../types.ts';
import { filterConversationsByQuery } from '../utils/memory.ts';
import { formatChatRelativeTime } from '../utils/navigation.ts';

export interface InlineSearchSheetProps {
  conversations: Conversation[];
  activeConversationId: string;
  query: string;
  effectiveTheme: 'light' | 'dark';
  footerHidden?: boolean;
  recentSearches?: string[];
  onSelectRecentSearch?: (term: string) => void;
  onRemoveRecentSearch?: (term: string) => void;
  onClearRecentSearches?: () => void;
  onClearQuery: () => void;
  onSelectConversation: (convId: string) => void;
  onNewChat: () => void;
}

function getMessageMatchSnippet(conv: Conversation, query: string): string | null {
  const q = query.trim().toLowerCase();
  if (!q || conv.title.toLowerCase().includes(q)) return null;
  const hit = conv.messages.find((m) => m.content.toLowerCase().includes(q));
  if (!hit) return null;
  const raw = hit.content.replace(/\s+/g, ' ').trim();
  const idx = raw.toLowerCase().indexOf(q);
  if (idx < 0) return null;
  const start = Math.max(0, idx - 26);
  const end = Math.min(raw.length, idx + q.length + 48);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < raw.length ? '…' : '';
  return `${prefix}${raw.slice(start, end)}${suffix}`;
}

export const InlineSearchSheet: React.FC<InlineSearchSheetProps> = ({
  conversations,
  activeConversationId,
  query,
  effectiveTheme,
  footerHidden = false,
  recentSearches = [],
  onSelectRecentSearch,
  onRemoveRecentSearch,
  onClearRecentSearches,
  onClearQuery,
  onSelectConversation,
  onNewChat,
}) => {
  const isDark = effectiveTheme === 'dark';

  const filteredChats = useMemo(() => {
    const matched = filterConversationsByQuery(conversations, query);
    return [...matched].sort((a, b) => {
      const tb = Date.parse(b.updatedAt);
      const ta = Date.parse(a.updatedAt);
      const safeB = Number.isNaN(tb) ? 0 : tb;
      const safeA = Number.isNaN(ta) ? 0 : ta;
      return safeB - safeA;
    });
  }, [conversations, query]);

  const trimmedQuery = query.trim();

  return (
    <div
      data-testid="inline-search-sheet"
      className="jv-inline-search-sheet relative flex h-full w-full flex-col overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-editor)',
        color: 'var(--text-primary)',
      }}
    >
      <div
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain pt-2.5 md:pt-3 md:pb-24 ${
          footerHidden ? 'pb-20' : 'pb-[calc(6.5rem+env(safe-area-inset-bottom))]'
        }`}
        role="region"
        aria-label="Search chats results"
      >
        {recentSearches.length > 0 && (
          <div
            data-testid="recent-search-chips"
            aria-label="Recent searches"
            className="mx-auto w-full max-w-[780px] px-3.5 pb-2 sm:px-5"
          >
            <div className="mb-1.5 flex items-center justify-between gap-2 px-0.5">
              <span
                className="inline-flex items-center gap-1.5 text-[11.5px] font-medium tracking-[0.01em]"
                style={{ color: 'var(--text-muted)' }}
              >
                <Clock size={12} strokeWidth={2} aria-hidden="true" />
                Recent
              </span>
              {onClearRecentSearches && (
                <button
                  type="button"
                  onClick={onClearRecentSearches}
                  className="jv-focus rounded-md border-0 bg-transparent px-1.5 py-0.5 text-[11.5px] font-medium transition-colors hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Clear
                </button>
              )}
            </div>
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {recentSearches.map((term) => {
                const isSelected = trimmedQuery.toLowerCase() === term.toLowerCase();
                return (
                  <div
                    key={term}
                    className="inline-flex min-h-[32px] shrink-0 items-center overflow-hidden rounded-full border transition-colors"
                    style={{
                      backgroundColor: isSelected
                        ? isDark
                          ? 'rgba(255, 255, 255, 0.14)'
                          : 'rgba(42, 31, 23, 0.09)'
                        : isDark
                          ? 'rgba(255, 255, 255, 0.06)'
                          : '#F4F0EA',
                      borderColor: isSelected
                        ? isDark
                          ? 'rgba(255, 255, 255, 0.22)'
                          : 'rgba(42, 31, 23, 0.16)'
                        : 'transparent',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectRecentSearch?.(term)}
                      className="jv-focus max-w-[168px] truncate border-0 bg-transparent py-1.5 pl-3 pr-1.5 text-[13px] leading-none font-normal"
                      style={{ color: 'var(--text-primary)' }}
                      title={term}
                    >
                      {term}
                    </button>
                    {onRemoveRecentSearch && (
                      <button
                        type="button"
                        onClick={() => onRemoveRecentSearch(term)}
                        aria-label={`Remove ${term} from recent searches`}
                        className="jv-focus flex h-[30px] w-[26px] shrink-0 items-center justify-center rounded-r-full border-0 bg-transparent pr-0.5 transition-colors hover:bg-black/[0.08] dark:hover:bg-white/[0.12]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <X size={12} strokeWidth={2.2} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {filteredChats.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <span
              className="mb-3 flex h-11 w-11 items-center justify-center rounded-full"
              style={{
                backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(42,31,23,0.05)',
                color: 'var(--text-muted)',
              }}
            >
              <Search size={19} strokeWidth={1.8} />
            </span>
            <p
              className="text-[15px] font-medium"
              style={{ color: 'var(--text-primary)' }}
            >
              {trimmedQuery ? `No chats matching “${trimmedQuery}”` : 'No chats yet'}
            </p>
            <p
              className="mt-1 text-[13px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {trimmedQuery
                ? 'Try a different keyword or start a new chat.'
                : 'Tap the + button below to start your first conversation.'}
            </p>
            {trimmedQuery && (
              <button
                type="button"
                onClick={onClearQuery}
                className="jv-press jv-focus mt-4 inline-flex items-center gap-1.5 rounded-full border-0 px-4 py-2 text-[13px] font-medium"
                style={{
                  backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(42,31,23,0.06)',
                  color: 'var(--text-primary)',
                }}
              >
                <X size={14} /> Clear search
              </button>
            )}
          </div>
        ) : (
          <ul className="mx-auto flex w-full max-w-[780px] flex-col px-1.5 sm:px-3">
            {filteredChats.map((conv) => {
              const title = conv.title.trim() || 'New conversation';
              const relTime = formatChatRelativeTime(conv.updatedAt);
              const snippet = trimmedQuery ? getMessageMatchSnippet(conv, trimmedQuery) : null;
              const isActive = conv.id === activeConversationId;

              return (
                <li key={conv.id}>
                  <button
                    type="button"
                    onClick={() => onSelectConversation(conv.id)}
                    aria-current={isActive ? 'true' : undefined}
                    className={`jv-focus flex min-h-[54px] w-full items-center justify-between gap-4 rounded-2xl border-0 px-4 py-3.5 text-left transition-colors duration-150 sm:px-5 ${
                      isActive
                        ? isDark
                          ? 'bg-white/[0.07]'
                          : 'bg-[#F4F0EA]'
                        : isDark
                          ? 'bg-transparent hover:bg-white/[0.05] active:bg-white/[0.08]'
                          : 'bg-transparent hover:bg-black/[0.035] active:bg-black/[0.06]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {conv.pinned && (
                          <Pin
                            size={13}
                            strokeWidth={2}
                            className="shrink-0"
                            style={{ color: 'var(--accent-strong)' }}
                            aria-label="Pinned"
                          />
                        )}
                        <span
                          className="truncate text-[16px] leading-[1.35] font-normal tracking-[-0.01em] sm:text-[15.5px]"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {title}
                        </span>
                      </div>
                      {snippet && (
                        <p
                          className="mt-0.5 truncate text-[13px] leading-snug"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {snippet}
                        </p>
                      )}
                    </div>

                    {relTime && (
                      <span
                        className="shrink-0 text-[13.5px] leading-none font-normal tabular-nums"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {relTime}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Floating circular New Chat (+) action button matching Screenshot 1 */}
      <button
        type="button"
        onClick={onNewChat}
        aria-label="New chat"
        title="New chat"
        data-testid="inline-search-new-chat"
        className={`jv-press jv-focus absolute right-4 z-30 flex h-12 w-12 items-center justify-center rounded-full border-0 transition-[transform,bottom] duration-150 md:right-6 md:bottom-6 ${
          footerHidden ? 'bottom-4' : 'bottom-[calc(4.6rem+env(safe-area-inset-bottom))]'
        }`}
        style={{
          backgroundColor: isDark ? '#F5E7D7' : '#141413',
          color: isDark ? '#17110D' : '#FFFFFF',
          boxShadow: isDark
            ? '0 8px 24px rgba(0, 0, 0, 0.45)'
            : '0 8px 24px rgba(20, 20, 19, 0.22)',
        }}
      >
        <Plus size={22} strokeWidth={2} />
      </button>
    </div>
  );
};
