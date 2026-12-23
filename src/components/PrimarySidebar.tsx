import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  Folder,
  ListFilter,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Pin,
  RefreshCw,
  Settings,
  Sparkles,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react';
import type { AssistantId, Conversation, Project, ScreenId } from '../types.ts';
import { groupConversationsByDate } from '../utils/memory.ts';
import { formatAssistantLabel } from '../utils/assistant.ts';
import { MOBILE_FOOTER_ITEMS, PRIMARY_NAV_ITEMS } from '../utils/navigation.ts';
import { ConfirmModal } from './ConfirmModal.tsx';

const NAV_ICONS: Record<ScreenId, React.ComponentType<{ size?: number; strokeWidth?: number }>> = {
  home: MessageSquare,
  projects: Folder,
  ide: Code2,
  'live-voice': AudioLines,
  settings: Settings,
  brand: Sparkles,
};

const StackedProjectsIcon: React.FC<{ size?: number }> = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M6.5 3.5h7M5 6.2h10M4.5 9h11a1.5 1.5 0 0 1 1.48 1.75l-.8 4.8A2 2 0 0 1 14.2 17H5.8a2 2 0 0 1-1.97-1.45l-.8-4.8A1.5 1.5 0 0 1 4.5 9Z"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export interface PrimarySidebarProps {
  open: boolean;
  screen: ScreenId;
  settingsOpen: boolean;
  activeAssistant: AssistantId;
  assistantNames?: { jarvisName?: string; haniaName?: string };
  effectiveTheme: 'light' | 'dark';
  userName: string;
  conversations: Conversation[];
  projects: Project[];
  activeConversationId: string;
  memoryCount: number;
  onSelectScreen: (screen: ScreenId) => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onExportAllData: () => void;
  onCloseSidebar: () => void;
  onSelectConversation: (id: string) => void;
  onOpenProject: (projectId: string) => void;
  onNewConversation: () => void;
  onRenameConversation: (id: string, title: string) => void;
  onTogglePinConversation: (id: string) => void;
  onDuplicateConversation: (id: string) => void;
  onClearConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onExportConversation: (id: string) => void;
}

export const PrimarySidebar: React.FC<PrimarySidebarProps> = ({
  open,
  screen,
  settingsOpen,
  activeAssistant,
  assistantNames,
  effectiveTheme,
  conversations,
  projects,
  activeConversationId,
  onSelectScreen,
  onOpenSettings,
  onCloseSidebar,
  onSelectConversation,
  onOpenProject,
  onNewConversation,
  onRenameConversation,
  onTogglePinConversation,
  onDuplicateConversation,
  onClearConversation,
  onDeleteConversation,
  onExportConversation,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [pinnedExpanded, setPinnedExpanded] = useState(true);
  const [recentSortMode, setRecentSortMode] = useState<'recent' | 'active-only'>('recent');
  const [openMenuConvId, setOpenMenuConvId] = useState<string | null>(null);
  const [renamingConvId, setRenamingConvId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmState, setConfirmState] = useState<
    { kind: 'clear'; convId: string } | { kind: 'delete'; convId: string; title: string } | null
  >(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const drawerTouchRef = useRef<{ x: number; y: number } | null>(null);

  const isVoiceDark = screen === 'live-voice' && effectiveTheme === 'dark';
  const isDarkUi = effectiveTheme === 'dark';

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = conversations;
    if (recentSortMode === 'active-only') {
      list = list.filter((c) => c.messages.length > 0);
    }
    if (!q) return list;
    return list.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q)),
    );
  }, [conversations, searchQuery, recentSortMode]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sorted = [...projects].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
    if (!q) return sorted.slice(0, 3);
    return sorted.filter(
      (p) => p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q),
    );
  }, [projects, searchQuery]);

  const grouped = useMemo(
    () => groupConversationsByDate(filteredConversations),
    [filteredConversations],
  );

  const recentList = useMemo(
    () => [...grouped.today, ...grouped.earlier],
    [grouped.today, grouped.earlier],
  );

  useEffect(() => {
    if (!openMenuConvId) return;
    const close = () => setOpenMenuConvId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openMenuConvId]);

  const closeOnMobile = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      onCloseSidebar();
    }
  };

  const sidebarBg = isVoiceDark ? '#17100B' : 'var(--bg-sidebar)';
  const sidebarBorder = isVoiceDark ? '#2E2118' : 'var(--border-soft)';
  const textMain = isVoiceDark ? '#FFE9D2' : 'var(--text-primary)';
  const textMuted = isVoiceDark ? '#B9A28C' : 'var(--text-muted)';
  const textFaint = isVoiceDark ? '#9B8572' : 'var(--text-faint)';
  const dockControlBg = isVoiceDark ? '#241810' : 'var(--bg-card-solid)';
  const dockShadow = isDarkUi
    ? '0 2px 10px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.05)'
    : '0 1px 4px rgba(42, 31, 23, 0.07), 0 0 0 1px rgba(42, 31, 23, 0.05)';

  const renderConvRow = (conv: Conversation, showChatIcon: boolean) => {
    const isActive = screen === 'home' && conv.id === activeConversationId;
    const isMenuOpen = openMenuConvId === conv.id;
    const isRenaming = renamingConvId === conv.id;

    return (
      <div key={conv.id} className="relative">
        {isRenaming ? (
          <form
            className="mx-2 flex min-h-[44px] items-center gap-1 rounded-xl px-3"
            style={{ backgroundColor: isVoiceDark ? 'rgba(255,255,255,0.08)' : 'var(--bg-active)' }}
            onSubmit={(e) => {
              e.preventDefault();
              if (renameDraft.trim()) onRenameConversation(conv.id, renameDraft.trim());
              setRenamingConvId(null);
            }}
          >
            <input
              autoFocus
              aria-label="Rename conversation"
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={() => setRenamingConvId(null)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setRenamingConvId(null);
              }}
              className="w-full rounded border px-2 py-1 text-[14px] outline-none"
              style={{
                backgroundColor: isVoiceDark ? '#241810' : 'var(--bg-input)',
                borderColor: isVoiceDark ? '#5A3A20' : 'var(--border-input)',
                color: textMain,
              }}
            />
          </form>
        ) : (
          <div
            className={`group mx-2 flex min-h-[44px] items-center gap-2 rounded-xl px-3 transition-colors ${
              isActive ? 'font-semibold' : 'jv-hover font-normal'
            }`}
            style={{
              backgroundColor: isActive
                ? isVoiceDark
                  ? 'rgba(255,169,77,0.14)'
                  : 'var(--bg-subtle)'
                : undefined,
              color: textMain,
            }}
          >
            <button
              type="button"
              tabIndex={open ? 0 : -1}
              onClick={() => {
                onSelectConversation(conv.id);
                onSelectScreen('home');
                closeOnMobile();
              }}
              className="jv-focus flex min-h-[44px] min-w-0 flex-1 items-center gap-3.5 border-0 bg-transparent p-0 text-left text-[15px] text-inherit"
            >
              {showChatIcon && (
                <span className="shrink-0" style={{ color: textMuted }}>
                  <MessageCircle size={18} strokeWidth={1.75} />
                </span>
              )}
              <span className="min-w-0 flex-1 truncate">{conv.title}</span>
            </button>
            <button
              type="button"
              tabIndex={open ? 0 : -1}
              aria-label={`Actions for ${conv.title}`}
              aria-expanded={isMenuOpen}
              onClick={(e) => {
                e.stopPropagation();
                setOpenMenuConvId(isMenuOpen ? null : conv.id);
              }}
              className={`jv-focus flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-0 transition-opacity ${
                isActive || isMenuOpen
                  ? 'opacity-85'
                  : 'opacity-0 group-hover:opacity-80 focus:opacity-100'
              }`}
              style={{
                backgroundColor: isMenuOpen
                  ? isVoiceDark
                    ? 'rgba(255,255,255,0.12)'
                    : 'var(--bg-card)'
                  : 'transparent',
                color: textMuted,
              }}
            >
              <MoreHorizontal size={15} />
            </button>
          </div>
        )}

        {isMenuOpen && (
          <div
            role="menu"
            aria-label={`Actions for ${conv.title}`}
            onClick={(e) => e.stopPropagation()}
            className="jv-menu-pop absolute top-11 right-3 z-50 w-44 rounded-2xl border p-1.5"
            style={{
              backgroundColor: 'var(--bg-card-solid)',
              borderColor: 'var(--border-card)',
              boxShadow: 'var(--shadow-menu)',
              color: 'var(--text-primary)',
            }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onTogglePinConversation(conv.id);
                setOpenMenuConvId(null);
              }}
              className="jv-hover jv-focus flex h-9 w-full items-center gap-2.5 rounded-xl border-0 bg-transparent px-2.5 text-left text-[13px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              <Pin size={14} /> {conv.pinned ? 'Unpin' : 'Pin'}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setRenamingConvId(conv.id);
                setRenameDraft(conv.title);
                setOpenMenuConvId(null);
              }}
              className="jv-hover jv-focus flex h-9 w-full items-center gap-2.5 rounded-xl border-0 bg-transparent px-2.5 text-left text-[13px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              <Pencil size={14} /> Rename
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onDuplicateConversation(conv.id);
                setOpenMenuConvId(null);
              }}
              className="jv-hover jv-focus flex h-9 w-full items-center gap-2.5 rounded-xl border-0 bg-transparent px-2.5 text-left text-[13px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              <Copy size={14} /> Duplicate
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onExportConversation(conv.id);
                setOpenMenuConvId(null);
              }}
              className="jv-hover jv-focus flex h-9 w-full items-center gap-2.5 rounded-xl border-0 bg-transparent px-2.5 text-left text-[13px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              <Download size={14} /> Export
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setConfirmState({ kind: 'clear', convId: conv.id });
                setOpenMenuConvId(null);
              }}
              className="jv-hover jv-focus flex h-9 w-full items-center gap-2.5 rounded-xl border-0 bg-transparent px-2.5 text-left text-[13px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              <RefreshCw size={14} /> Clear messages
            </button>
            <div className="my-1 h-px" style={{ backgroundColor: 'var(--border-soft)' }} />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setConfirmState({ kind: 'delete', convId: conv.id, title: conv.title });
                setOpenMenuConvId(null);
              }}
              className="jv-hover jv-focus flex h-9 w-full items-center gap-2.5 rounded-xl border-0 bg-transparent px-2.5 text-left text-[13px] font-bold"
              style={{ color: 'var(--status-danger)' }}
            >
              <Trash2 size={14} /> Delete
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Animated Mobile Drawer Backdrop */}
      <div
        className={`fixed inset-0 z-40 bg-black/30 backdrop-blur-[1px] transition-opacity duration-300 ease-out lg:hidden ${
          open ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        onClick={onCloseSidebar}
        aria-hidden="true"
      />

      <aside
        aria-label="Primary sidebar"
        aria-hidden={!open}
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (t) drawerTouchRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          const start = drawerTouchRef.current;
          drawerTouchRef.current = null;
          const t = e.changedTouches[0];
          if (!start || !t) return;
          const dx = t.clientX - start.x;
          const dy = t.clientY - start.y;
          if (dx < -52 && Math.abs(dx) > Math.abs(dy) * 1.2) {
            onCloseSidebar();
          }
        }}
        className={`fixed inset-y-0 left-0 z-50 flex shrink-0 touch-pan-y flex-col overflow-hidden rounded-r-[28px] border-y border-r transition-[transform,width,margin,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:static lg:z-auto lg:my-2.5 lg:rounded-[24px] ${
          open
            ? 'w-[86vw] max-w-[336px] translate-x-0 opacity-100 lg:ml-2.5 lg:w-[272px] lg:border'
            : 'pointer-events-none w-[86vw] max-w-[336px] -translate-x-full border-transparent opacity-0 lg:ml-0 lg:w-0 lg:translate-x-0 lg:border-0 lg:opacity-0'
        }`}
        style={{
          backgroundColor: sidebarBg,
          borderColor: sidebarBorder,
          color: textMain,
          boxShadow: open
            ? isDarkUi
              ? '0 8px 30px rgba(0, 0, 0, 0.45)'
              : '0 4px 22px rgba(42, 31, 23, 0.08)'
            : 'none',
        }}
      >
        <div className="flex h-full w-[86vw] max-w-[336px] shrink-0 flex-col lg:w-[272px]">
          {/* Claude-Matched Editorial Header */}
          <div className="flex shrink-0 items-center justify-between px-5 pt-4 pb-2.5">
            <button
              type="button"
              tabIndex={open ? 0 : -1}
              onClick={() => {
                onSelectScreen('home');
                closeOnMobile();
              }}
              className="jv-focus font-serif-display border-0 bg-transparent p-0 text-left text-[26px] leading-none font-medium tracking-[-0.02em]"
              style={{ color: textMain }}
            >
              {formatAssistantLabel(activeAssistant, assistantNames)}
            </button>

            <button
              type="button"
              tabIndex={open ? 0 : -1}
              onClick={onCloseSidebar}
              aria-label="Collapse sidebar"
              title="Collapse sidebar (Ctrl+B)"
              className="jv-hover jv-focus flex h-10 w-10 items-center justify-center rounded-full border-0 bg-transparent lg:h-8 lg:w-8"
              style={{ color: textMuted }}
            >
              <PanelLeftClose size={17} className="hidden lg:block" />
              <X size={18} className="lg:hidden" />
            </button>
          </div>

        {/* Workspace Quick Navigation Tabs (visible on tablet and desktop) */}
        <nav
          aria-label="Workspace"
          className="grid shrink-0 grid-cols-6 gap-0.5 px-2.5 pb-2"
        >
          {PRIMARY_NAV_ITEMS.map((item) => {
            const Icon = NAV_ICONS[item.id];
            const isActive = screen === item.id && !settingsOpen;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectScreen(item.id)}
                aria-label={item.label}
                title={item.label}
                aria-current={isActive ? 'page' : undefined}
                className="jv-hover jv-press jv-focus flex h-9 items-center justify-center rounded-xl border-0 transition-colors"
                style={{
                  backgroundColor: isActive
                    ? isVoiceDark
                      ? 'rgba(255,169,77,0.16)'
                      : 'var(--bg-subtle)'
                    : 'transparent',
                  color: isActive ? (isVoiceDark ? '#FFC24D' : textMain) : textMuted,
                }}
              >
                <Icon size={17} strokeWidth={isActive ? 2.2 : 1.8} />
              </button>
            );
          })}
        </nav>

        {/* Scrollable Pinned & Recents List (100% Claude Match) */}
        <div className="min-h-0 flex-1 overflow-y-auto pt-1 pb-2">
          {/* Pinned Collapsible Group */}
          <button
            type="button"
            onClick={() => setPinnedExpanded((v) => !v)}
            aria-expanded={pinnedExpanded}
            className="jv-focus flex min-h-[40px] w-full items-center justify-between border-0 bg-transparent px-5 py-1.5 text-left text-[13px] font-medium"
            style={{ color: textMuted }}
          >
            <span>Pinned</span>
            {pinnedExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>

          {pinnedExpanded && (
            <div className="space-y-0.5 pb-2">
              {filteredProjects.map((proj) => (
                <button
                  key={proj.id}
                  type="button"
                  onClick={() => {
                    onOpenProject(proj.id);
                    closeOnMobile();
                  }}
                  className="jv-hover jv-focus mx-2 flex min-h-[44px] w-[calc(100%-16px)] items-center gap-3.5 rounded-xl border-0 bg-transparent px-3 text-left text-[15px] font-normal transition-colors"
                  style={{ color: textMain }}
                >
                  <span className="shrink-0" style={{ color: textMuted }}>
                    <StackedProjectsIcon size={18} />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{proj.name}</span>
                </button>
              ))}
              {grouped.pinned.map((conv) => renderConvRow(conv, true))}
            </div>
          )}

          {/* Recents Section */}
          <div className="flex items-center justify-between px-5 pt-3 pb-1.5">
            <span className="text-[13px] font-medium" style={{ color: textMuted }}>
              Recents
            </span>
            <button
              type="button"
              onClick={() =>
                setRecentSortMode((m) => (m === 'recent' ? 'active-only' : 'recent'))
              }
              aria-label={
                recentSortMode === 'active-only' ? 'Show all chats' : 'Filter active chats'
              }
              title={recentSortMode === 'active-only' ? 'Showing active chats' : 'Filter chats'}
              className="jv-hover jv-focus flex h-9 w-9 items-center justify-center rounded-full border-0 bg-transparent"
              style={{
                color: recentSortMode === 'active-only' ? 'var(--accent-strong)' : textMuted,
              }}
            >
              <ListFilter size={16} />
            </button>
          </div>

          <div className="space-y-0.5 pb-3">
            {recentList.map((conv) => renderConvRow(conv, false))}

            {filteredConversations.length === 0 && filteredProjects.length === 0 && (
              <div className="px-5 py-6 text-center text-[13.5px] font-medium" style={{ color: textFaint }}>
                No matching chats
              </div>
            )}
          </div>
        </div>

        {/* Claude-Matched Bottom Sidebar Dock: [Settings] [Search Pill] [New Chat] */}
        <div className="flex shrink-0 items-center gap-2.5 px-4 pt-2 pb-[calc(14px+env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => {
              onOpenSettings();
              closeOnMobile();
            }}
            aria-label="Open settings"
            title="Settings"
            className="jv-press jv-focus flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-0 transition-transform"
            style={{
              backgroundColor: dockControlBg,
              color: textMain,
              boxShadow: dockShadow,
            }}
          >
            <Settings size={19} strokeWidth={1.8} />
          </button>

          <label
            className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full px-4"
            style={{
              backgroundColor: dockControlBg,
              boxShadow: dockShadow,
            }}
          >
            <input
              ref={searchInputRef}
              aria-label="Search conversations"
              placeholder="Search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="min-w-0 flex-1 border-0 bg-transparent text-[14.5px] outline-none placeholder:opacity-70"
              style={{ color: textMain }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-0 bg-transparent"
                style={{ color: textMuted }}
              >
                <X size={14} />
              </button>
            )}
          </label>

          <button
            type="button"
            onClick={() => {
              onNewConversation();
              onSelectScreen('home');
              closeOnMobile();
            }}
            aria-label="New chat"
            title="New chat (Ctrl+N)"
            className="jv-press jv-focus flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-0 transition-transform"
            style={{
              backgroundColor: isDarkUi ? '#FFE9D2' : '#1E1B18',
              color: isDarkUi ? '#17100B' : '#FFFFFF',
              boxShadow: '0 3px 10px rgba(0, 0, 0, 0.16)',
            }}
          >
            <SquarePen size={18} strokeWidth={2} />
          </button>
        </div>
      </div>
      </aside>

      <ConfirmModal
        open={confirmState !== null}
        title={confirmState?.kind === 'delete' ? 'Delete conversation?' : 'Clear conversation?'}
        description={
          confirmState?.kind === 'delete'
            ? `"${confirmState.title}" and all of its messages will be permanently removed.`
            : 'All messages in this conversation will be removed. Your shared long-term memory remains intact.'
        }
        confirmLabel={confirmState?.kind === 'delete' ? 'Delete' : 'Clear'}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          if (confirmState?.kind === 'delete') onDeleteConversation(confirmState.convId);
          else if (confirmState?.kind === 'clear') onClearConversation(confirmState.convId);
          setConfirmState(null);
        }}
      />
    </>
  );
};

interface MobileFooterNavProps {
  screen: ScreenId;
  settingsOpen: boolean;
  activeAssistant?: AssistantId;
  effectiveTheme?: 'light' | 'dark';
  hidden?: boolean;
  onSelectScreen: (screen: ScreenId) => void;
  onOpenSettings: () => void;
}

export const MobileFooterNav: React.FC<MobileFooterNavProps> = ({
  screen,
  settingsOpen,
  activeAssistant = 'jarvis',
  effectiveTheme = 'light',
  hidden = false,
  onSelectScreen,
  onOpenSettings,
}) => {
  const isVoiceDark = screen === 'live-voice' && effectiveTheme === 'dark';
  const voiceBg = activeAssistant === 'hania' ? '#060305' : '#030202';

  return (
    <nav
      aria-label="Navigation"
      aria-hidden={hidden}
      className={`fixed right-0 bottom-0 left-0 z-30 grid h-14 grid-cols-5 items-center border-0 px-3 pb-[env(safe-area-inset-bottom)] transition-[transform,opacity] duration-200 ease-out md:hidden ${
        hidden ? 'pointer-events-none translate-y-full opacity-0' : 'translate-y-0 opacity-100'
      }`}
      style={{
        backgroundColor: isVoiceDark ? voiceBg : 'var(--bg-editor)',
        boxShadow: effectiveTheme === 'dark' ? '0 -1px 0 rgba(255,255,255,0.06)' : '0 -1px 0 var(--border-soft)',
      }}
    >
      {MOBILE_FOOTER_ITEMS.map((item) => {
        const Icon = NAV_ICONS[item.id];
        const isActive = item.id === 'settings' ? settingsOpen : screen === item.id && !settingsOpen;
        return (
          <button
            key={item.id}
            type="button"
            tabIndex={hidden ? -1 : 0}
            onClick={() => {
              if (item.id === 'settings') onOpenSettings();
              else onSelectScreen(item.id);
            }}
            aria-label={item.label}
            title={item.label}
            aria-current={isActive ? 'page' : undefined}
            className="jv-press jv-focus flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border-0 bg-transparent p-0 transition-colors"
            style={{
              color: isActive
                ? isVoiceDark
                  ? activeAssistant === 'hania'
                    ? '#FF8FB1'
                    : '#FFC145'
                  : 'var(--text-primary)'
                : isVoiceDark
                  ? '#A89378'
                  : 'var(--text-muted)',
            }}
          >
            <span
              className="flex h-9 w-14 items-center justify-center rounded-full transition-colors"
              style={{
                backgroundColor: isActive
                  ? isVoiceDark
                    ? activeAssistant === 'hania'
                      ? 'rgba(255,143,177,0.18)'
                      : 'rgba(255,193,69,0.18)'
                    : 'var(--bg-subtle)'
                  : 'transparent',
              }}
            >
              <Icon size={21} strokeWidth={isActive ? 2.25 : 1.8} />
            </span>
          </button>
        );
      })}
    </nav>
  );
};
