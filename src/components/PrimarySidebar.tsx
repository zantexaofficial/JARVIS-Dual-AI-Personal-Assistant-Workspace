import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Brain,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  Folder,
  Link2,
  ListFilter,
  MessageCircle,
  MessageSquare,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Settings,
  Share2,
  Sparkles,
  SquarePen,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { AssistantId, Conversation, Project, ScreenId } from '../types.ts';
import { groupConversationsByDate } from '../utils/memory.ts';
import { formatAssistantLabel } from '../utils/assistant.ts';
import {
  formatChatLocalTime,
  formatChatRelativeTime,
  formatConversationShareText,
  LONG_PRESS_DURATION_MS,
  MOBILE_FOOTER_ITEMS,
  PRIMARY_NAV_ITEMS,
  shouldCancelLongPress,
  type DrawerDragTargets,
} from '../utils/navigation.ts';
import { ConfirmModal } from './ConfirmModal.tsx';
import { FloatingMenu, type FloatingMenuItem } from './FloatingMenu.tsx';
import { Tooltip } from './Tooltip.tsx';

const NAV_ICONS: Record<ScreenId, React.ComponentType<{ size?: number; strokeWidth?: number }>> = {
  home: MessageSquare,
  projects: Folder,
  ide: Code2,
  'live-voice': AudioLines,
  settings: Settings,
  brand: Sparkles,
  memory: Brain,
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

function formatChatMetaDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export interface PrimarySidebarProps {
  open: boolean;
  screen: ScreenId;
  settingsOpen: boolean;
  activeAssistant: AssistantId;
  assistantNames?: { jarvisName?: string; haniaName?: string };
  effectiveTheme: 'light' | 'dark';
  userName: string;
  userPhotoUrl?: string | null;
  conversations: Conversation[];
  projects: Project[];
  activeConversationId: string;
  memoryCount: number;
  onSelectScreen: (screen: ScreenId) => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onExportAllData: () => void;
  onOpenSidebar?: () => void;
  onOpenQuickSearch?: () => void;
  onShowNotice?: (notice: {
    title: string;
    message?: string;
    tone?: 'accent' | 'success' | 'info';
  }) => void;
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
  dragTargetsRef?: React.MutableRefObject<DrawerDragTargets>;
}

export const PrimarySidebar: React.FC<PrimarySidebarProps> = ({
  open,
  screen,
  settingsOpen,
  activeAssistant,
  assistantNames,
  effectiveTheme,
  userName,
  userPhotoUrl,
  conversations,
  projects,
  memoryCount,
  activeConversationId,
  onSelectScreen,
  onOpenSettings,
  onToggleTheme,
  onOpenSidebar,
  onOpenQuickSearch,
  onShowNotice,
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
  dragTargetsRef,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [pinnedExpanded, setPinnedExpanded] = useState(true);
  const [recentSortMode, setRecentSortMode] = useState<'recent' | 'active-only'>('recent');
  const [chatMenu, setChatMenu] = useState<{
    convId: string;
    anchorEl: HTMLElement | null;
    virtualPoint: { x: number; y: number } | null;
    returnFocusEl: HTMLElement | null;
  } | null>(null);
  const [pressedConvId, setPressedConvId] = useState<string | null>(null);
  const [renamingConvId, setRenamingConvId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmState, setConfirmState] = useState<
    { kind: 'clear'; convId: string } | { kind: 'delete'; convId: string; title: string } | null
  >(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const drawerTouchRef = useRef<{ x: number; y: number; active: boolean; lastDx: number } | null>(null);
  const drawerAsideRef = useRef<HTMLElement | null>(null);
  const drawerBackdropRef = useRef<HTMLDivElement | null>(null);
  const setAsideNode = (el: HTMLElement | null) => {
    drawerAsideRef.current = el;
    if (dragTargetsRef) dragTargetsRef.current.aside = el;
  };
  const setBackdropNode = (el: HTMLDivElement | null) => {
    drawerBackdropRef.current = el;
    if (dragTargetsRef) dragTargetsRef.current.backdrop = el;
  };
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const twoFingerTapRef = useRef<{
    convId: string;
    x: number;
    y: number;
    moved: boolean;
    target: HTMLElement | null;
  } | null>(null);
  const suppressClickConvRef = useRef<string | null>(null);
  const menuTriggerRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const sidebarListScrollRef = useRef<HTMLDivElement>(null);

  const isVoiceDark = screen === 'live-voice' && effectiveTheme === 'dark';
  const isDarkUi = effectiveTheme === 'dark';

  const openMenuConv = useMemo(
    () => (chatMenu ? conversations.find((c) => c.id === chatMenu.convId) || null : null),
    [chatMenu, conversations],
  );
  const openMenuConvId = chatMenu?.convId ?? null;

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

  const closeChatMenu = () => {
    setChatMenu(null);
  };

  const openChatMenuAtAnchor = (convId: string, anchorEl: HTMLElement) => {
    setChatMenu({
      convId,
      anchorEl,
      virtualPoint: null,
      returnFocusEl: anchorEl,
    });
  };

  const openChatMenuAtPoint = (
    convId: string,
    point: { x: number; y: number },
    returnFocusEl: HTMLElement | null,
  ) => {
    setChatMenu({
      convId,
      anchorEl: null,
      virtualPoint: point,
      returnFocusEl,
    });
  };

  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
    setPressedConvId(null);
  };

  const closeOnMobile = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      onCloseSidebar();
    }
  };

  const notify = (title: string, message?: string, tone: 'accent' | 'success' | 'info' = 'info') => {
    onShowNotice?.({ title, message, tone });
  };

  const copyTextSafe = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  };

  const handleCopyTitle = async (conv: Conversation) => {
    const ok = await copyTextSafe(conv.title);
    notify(ok ? 'Title copied' : 'Could not copy', ok ? conv.title : undefined, ok ? 'success' : 'info');
  };

  const handleShareConversation = async (conv: Conversation) => {
    const text = formatConversationShareText(conv);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: conv.title, text });
        return;
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return;
      }
    }
    const ok = await copyTextSafe(text);
    notify(
      ok ? 'Copied to share' : 'Could not share',
      ok ? 'Conversation summary copied to clipboard' : undefined,
      ok ? 'success' : 'info',
    );
  };

  const handleRailSearchClick = () => {
    if (onOpenQuickSearch) {
      onOpenQuickSearch();
    } else if (onOpenSidebar) {
      onOpenSidebar();
      window.setTimeout(() => searchInputRef.current?.focus(), 220);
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
  const primaryCtaBg = isDarkUi ? '#FFE9D2' : '#1E1B18';
  const primaryCtaFg = isDarkUi ? '#17100B' : '#FFFFFF';
  const userInitial = (userName?.trim()?.[0] || 'U').toUpperCase();

  const renderConvRow = (conv: Conversation, showChatIcon: boolean) => {
    const isActive = screen === 'home' && conv.id === activeConversationId;
    const isMenuOpen = openMenuConvId === conv.id;
    const isRenaming = renamingConvId === conv.id;
    const isPressed = pressedConvId === conv.id;

    return (
      <div key={conv.id} className="relative">
        {isRenaming ? (
          <form
            className="mx-2 flex min-h-[42px] items-center gap-1 rounded-xl px-3"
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
            className={`group mx-2 flex min-h-[42px] items-center gap-1.5 rounded-xl px-2.5 transition-[background-color,transform] duration-150 ${
              isActive ? 'font-semibold' : 'jv-hover font-normal'
            } ${isPressed ? 'scale-[0.985]' : ''}`}
            style={{
              backgroundColor:
                isActive || isPressed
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
              onContextMenu={(e) => {
                // Block browser context menu on chat rows only and open menu at pointer
                e.preventDefault();
                e.stopPropagation();
                clearLongPress();
                openChatMenuAtPoint(conv.id, { x: e.clientX, y: e.clientY }, e.currentTarget);
              }}
              onTouchStart={(e) => {
                // Two-finger tap on touchscreens opens menu at midpoint
                if (e.touches.length === 2) {
                  clearLongPress();
                  const t0 = e.touches[0];
                  const t1 = e.touches[1];
                  if (t0 && t1) {
                    twoFingerTapRef.current = {
                      convId: conv.id,
                      x: (t0.clientX + t1.clientX) / 2,
                      y: (t0.clientY + t1.clientY) / 2,
                      moved: false,
                      target: e.currentTarget,
                    };
                  }
                  return;
                }
                if (e.touches.length > 2) {
                  clearLongPress();
                  twoFingerTapRef.current = null;
                  return;
                }
                const t = e.touches[0];
                if (!t) return;
                clearLongPress();
                twoFingerTapRef.current = null;
                suppressClickConvRef.current = null;
                longPressStartRef.current = { x: t.clientX, y: t.clientY };
                const rowTarget = e.currentTarget;
                setPressedConvId(conv.id);
                longPressTimerRef.current = window.setTimeout(() => {
                  longPressTimerRef.current = null;
                  setPressedConvId(null);
                  suppressClickConvRef.current = conv.id;
                  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
                    try {
                      navigator.vibrate(14);
                    } catch {
                      // Ignore unsupported vibration
                    }
                  }
                  openChatMenuAtPoint(conv.id, { x: t.clientX, y: t.clientY }, rowTarget);
                }, LONG_PRESS_DURATION_MS);
              }}
              onTouchMove={(e) => {
                if (twoFingerTapRef.current && twoFingerTapRef.current.convId === conv.id) {
                  const t0 = e.touches[0];
                  const t1 = e.touches[1];
                  if (t0 && t1) {
                    const mx = (t0.clientX + t1.clientX) / 2;
                    const my = (t0.clientY + t1.clientY) / 2;
                    if (
                      shouldCancelLongPress(
                        { x: twoFingerTapRef.current.x, y: twoFingerTapRef.current.y },
                        { x: mx, y: my },
                      )
                    ) {
                      twoFingerTapRef.current.moved = true;
                    }
                  } else {
                    twoFingerTapRef.current.moved = true;
                  }
                  clearLongPress();
                  return;
                }
                const start = longPressStartRef.current;
                const t = e.touches[0];
                if (!start || !t) return;
                if (shouldCancelLongPress(start, { x: t.clientX, y: t.clientY })) {
                  clearLongPress();
                }
              }}
              onTouchEnd={(e) => {
                const pendingTwo = twoFingerTapRef.current;
                if (pendingTwo && pendingTwo.convId === conv.id && e.touches.length === 0) {
                  twoFingerTapRef.current = null;
                  if (!pendingTwo.moved) {
                    suppressClickConvRef.current = conv.id;
                    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
                      try {
                        navigator.vibrate(12);
                      } catch {
                        // Ignore unsupported vibration
                      }
                    }
                    openChatMenuAtPoint(
                      conv.id,
                      { x: pendingTwo.x, y: pendingTwo.y },
                      pendingTwo.target,
                    );
                  }
                }
                clearLongPress();
              }}
              onTouchCancel={() => {
                twoFingerTapRef.current = null;
                clearLongPress();
              }}
              onClick={() => {
                if (suppressClickConvRef.current === conv.id) {
                  suppressClickConvRef.current = null;
                  return;
                }
                onSelectConversation(conv.id);
                onSelectScreen('home');
                closeOnMobile();
              }}
              className="jv-focus flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 border-0 bg-transparent py-1 px-0 text-left text-[14.5px] text-inherit select-none"
              style={{ WebkitTouchCallout: 'none' }}
            >
              {showChatIcon && (
                <span className="shrink-0" style={{ color: conv.pinned ? 'var(--accent-strong)' : textMuted }}>
                  {conv.pinned ? (
                    <Pin size={14} strokeWidth={2} />
                  ) : (
                    <MessageCircle size={16} strokeWidth={1.75} />
                  )}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{conv.title}</span>
                {(() => {
                  const lastMsg = conv.messages[conv.messages.length - 1];
                  const preview = lastMsg?.content?.replace(/\s+/g, ' ').trim();
                  if (!preview) return null;
                  return (
                    <span
                      className="block truncate text-[11.5px] font-normal opacity-60"
                      style={{ color: textMuted }}
                    >
                      {preview.slice(0, 64)}
                    </span>
                  );
                })()}
              </span>
              {!showChatIcon && conv.pinned && (
                <Pin size={12} className="shrink-0 opacity-65" style={{ color: 'var(--accent-strong)' }} />
              )}
              {formatChatRelativeTime(conv.updatedAt, nowTick) && (
                <span
                  title={formatChatLocalTime(conv.updatedAt)}
                  className={`shrink-0 self-start pt-0.5 text-[11px] font-medium tabular-nums transition-opacity ${
                    isMenuOpen ? 'opacity-0' : 'opacity-60 group-hover:opacity-0 group-focus-within:opacity-0'
                  }`}
                  style={{ color: textFaint }}
                >
                  {formatChatRelativeTime(conv.updatedAt, nowTick)}
                </span>
              )}
            </button>
            <button
              ref={(el) => {
                if (el) menuTriggerRefs.current.set(conv.id, el);
                else menuTriggerRefs.current.delete(conv.id);
              }}
              type="button"
              tabIndex={open ? 0 : -1}
              aria-label={`Actions for ${conv.title}`}
              aria-haspopup="menu"
              aria-expanded={isMenuOpen}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openChatMenuAtPoint(conv.id, { x: e.clientX, y: e.clientY }, e.currentTarget);
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (isMenuOpen) {
                  closeChatMenu();
                } else {
                  openChatMenuAtAnchor(conv.id, e.currentTarget);
                }
              }}
              className={`jv-focus flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-0 transition-opacity ${
                isActive || isMenuOpen
                  ? 'opacity-90'
                  : 'opacity-80 [@media(hover:hover)]:lg:opacity-35 [@media(hover:hover)]:lg:group-hover:opacity-95 [@media(hover:hover)]:lg:group-focus-within:opacity-100 hover:!opacity-100'
              }`}
              style={{
                backgroundColor: isMenuOpen
                  ? isVoiceDark
                    ? 'rgba(255,255,255,0.14)'
                    : 'var(--bg-card)'
                  : 'transparent',
                color: textMuted,
              }}
            >
              <MoreHorizontal size={16} />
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
        ref={setBackdropNode}
        data-open={open}
        className={`jv-slide-backdrop fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px] lg:hidden ${
          open ? 'visible opacity-100 pointer-events-auto' : 'invisible opacity-0 pointer-events-none'
        }`}
        onClick={onCloseSidebar}
        aria-hidden="true"
      />

      {/* Desktop Collapsed Mini Icon Rail (smooth width/opacity swap with Expanded Sidebar on lg+) */}
      <nav
        aria-label="Sidebar quick rail"
        aria-hidden={open}
        inert={open ? true : undefined}
        className={`relative z-20 my-2.5 hidden shrink-0 flex-col items-center justify-between overflow-hidden rounded-[24px] py-3 transition-[width,margin,opacity] duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:flex ${
          open
            ? 'pointer-events-none ml-0 w-0 border-0 opacity-0'
            : 'pointer-events-auto ml-2.5 w-[58px] border opacity-100'
        }`}
        style={{
          backgroundColor: sidebarBg,
          borderColor: sidebarBorder,
          color: textMain,
          boxShadow: isDarkUi
            ? '0 8px 26px rgba(0, 0, 0, 0.42)'
            : '0 4px 20px rgba(42, 31, 23, 0.07)',
        }}
      >
          {/* Top actions */}
          <div className="flex flex-col items-center gap-1.5">
            <Tooltip content="Expand sidebar (Ctrl+B)" side="right">
              <button
                type="button"
                onClick={() => onOpenSidebar?.()}
                aria-label="Expand sidebar"
                className="jv-hover jv-press jv-focus flex h-9 w-9 items-center justify-center rounded-xl border-0 bg-transparent transition-colors"
                style={{ color: textMuted }}
              >
                <PanelLeftOpen size={18} strokeWidth={1.85} />
              </button>
            </Tooltip>

            <Tooltip content="New chat (Ctrl+N)" side="right">
              <button
                type="button"
                onClick={() => {
                  onNewConversation();
                  onSelectScreen('home');
                }}
                aria-label="New chat"
                className="jv-press jv-focus mt-1 flex h-9 w-9 items-center justify-center rounded-xl border-0 transition-transform"
                style={{
                  backgroundColor: primaryCtaBg,
                  color: primaryCtaFg,
                  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.16)',
                }}
              >
                <SquarePen size={16} strokeWidth={2} />
              </button>
            </Tooltip>

            <Tooltip content="Search chats (Ctrl+K)" side="right">
              <button
                type="button"
                onClick={handleRailSearchClick}
                aria-label="Search chats"
                className="jv-hover jv-press jv-focus flex h-9 w-9 items-center justify-center rounded-xl border-0 bg-transparent transition-colors"
                style={{ color: textMuted }}
              >
                <Search size={17} strokeWidth={1.9} />
              </button>
            </Tooltip>

            <div className="my-1.5 h-px w-6" style={{ backgroundColor: sidebarBorder }} />

            {(
              [
                ['projects', 'Projects', Folder],
                ['ide', 'IDE', Code2],
                ['live-voice', 'Live Voice', AudioLines],
                ['memory', 'Memories', Brain],
              ] as const
            ).map(([id, label, Icon]) => {
              const isActive = screen === id && !settingsOpen;
              return (
                <Tooltip key={id} content={label} side="right">
                  <button
                    type="button"
                    onClick={() => onSelectScreen(id)}
                    aria-label={label}
                    aria-current={isActive ? 'page' : undefined}
                    className="jv-hover jv-press jv-focus flex h-9 w-9 items-center justify-center rounded-xl border-0 transition-colors"
                    style={{
                      backgroundColor: isActive
                        ? isVoiceDark
                          ? 'rgba(255,169,77,0.18)'
                          : 'var(--bg-active)'
                        : 'transparent',
                      color: isActive ? (isVoiceDark ? '#FFC24D' : 'var(--accent-strong)') : textMuted,
                    }}
                  >
                    <Icon size={17} strokeWidth={isActive ? 2.15 : 1.8} />
                  </button>
                </Tooltip>
              );
            })}
          </div>

          {/* Bottom pinned small utility controls */}
          <div className="flex flex-col items-center gap-1.5">
            <div className="mb-1 h-px w-6" style={{ backgroundColor: sidebarBorder }} />
            <Tooltip content={isDarkUi ? 'Light mode' : 'Dark mode'} side="right">
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={isDarkUi ? 'Switch to light mode' : 'Switch to dark mode'}
                className="jv-hover jv-press jv-focus flex h-9 w-9 items-center justify-center rounded-xl border-0 bg-transparent transition-colors"
                style={{ color: textMuted }}
              >
                {isDarkUi ? <Sun size={17} strokeWidth={1.85} /> : <Moon size={17} strokeWidth={1.85} />}
              </button>
            </Tooltip>

            <Tooltip content="Settings" side="right">
              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="Open settings"
                className="jv-hover jv-press jv-focus flex h-9 w-9 items-center justify-center rounded-xl border-0 transition-colors"
                style={{
                  backgroundColor: settingsOpen
                    ? isVoiceDark
                      ? 'rgba(255,169,77,0.18)'
                      : 'var(--bg-active)'
                    : 'transparent',
                  color: settingsOpen
                    ? isVoiceDark
                      ? '#FFC24D'
                      : 'var(--accent-strong)'
                    : textMuted,
                }}
              >
                <Settings size={17} strokeWidth={1.85} />
              </button>
            </Tooltip>
          </div>
        </nav>

      {/* Expanded Desktop Sidebar & Mobile Slide-Over Drawer */}
      <aside
        ref={setAsideNode}
        data-open={open}
        aria-label="Primary sidebar"
        aria-hidden={!open}
        inert={!open ? true : undefined}
        onTouchStart={(e) => {
          if (typeof window !== 'undefined' && window.innerWidth >= 1024) return;
          const t = e.touches[0];
          if (!t) return;
          drawerTouchRef.current = { x: t.clientX, y: t.clientY, active: false, lastDx: 0 };
        }}
        onTouchMove={(e) => {
          const st = drawerTouchRef.current;
          if (!st || !open) return;
          const t = e.touches[0];
          if (!t) return;
          const dx = t.clientX - st.x;
          const dy = t.clientY - st.y;
          if (!st.active) {
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
            if (Math.abs(dx) > Math.abs(dy) * 1.15 && dx < 0) {
              st.active = true;
              if (drawerAsideRef.current) {
                drawerAsideRef.current.style.transition = 'none';
                drawerAsideRef.current.style.visibility = 'visible';
              }
              if (drawerBackdropRef.current) {
                drawerBackdropRef.current.style.transition = 'none';
                drawerBackdropRef.current.style.visibility = 'visible';
              }
            } else {
              drawerTouchRef.current = null;
              return;
            }
          }
          const clamped = Math.min(0, dx);
          st.lastDx = clamped;
          if (drawerAsideRef.current) {
            drawerAsideRef.current.style.transform = `translate3d(${clamped}px, 0, 0)`;
          }
          if (drawerBackdropRef.current) {
            const width = drawerAsideRef.current?.offsetWidth || 300;
            drawerBackdropRef.current.style.opacity = String(Math.max(0, 1 + clamped / width));
          }
        }}
        onTouchEnd={() => {
          const st = drawerTouchRef.current;
          drawerTouchRef.current = null;
          if (!st || !st.active) return;
          const aside = drawerAsideRef.current;
          const backdrop = drawerBackdropRef.current;
          if (aside) {
            aside.style.transition = '';
            aside.style.transform = '';
            aside.style.visibility = '';
          }
          if (backdrop) {
            backdrop.style.transition = '';
            backdrop.style.opacity = '';
            backdrop.style.visibility = '';
          }
          if (st.lastDx < -52) {
            onCloseSidebar();
          }
        }}
        onTouchCancel={() => {
          drawerTouchRef.current = null;
          if (drawerAsideRef.current) {
            drawerAsideRef.current.style.transition = '';
            drawerAsideRef.current.style.transform = '';
            drawerAsideRef.current.style.visibility = '';
          }
          if (drawerBackdropRef.current) {
            drawerBackdropRef.current.style.transition = '';
            drawerBackdropRef.current.style.opacity = '';
            drawerBackdropRef.current.style.visibility = '';
          }
        }}
        className={`jv-slide-drawer jv-slide-drawer-lg fixed inset-y-0 left-0 z-50 flex w-[86vw] max-w-[336px] shrink-0 touch-pan-y flex-col overflow-hidden rounded-r-[28px] border-y border-r pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] will-change-transform lg:static lg:z-auto lg:my-2.5 lg:translate-x-0 lg:rounded-[24px] lg:pt-0 lg:pb-0 lg:pl-0 ${
          open
            ? 'visible translate-x-0 pointer-events-auto lg:ml-2.5 lg:w-[272px] lg:border lg:opacity-100'
            : 'invisible -translate-x-full pointer-events-none border-transparent lg:ml-0 lg:w-0 lg:border-0 lg:opacity-0'
        }`}
        style={{
          backgroundColor: sidebarBg,
          borderColor: sidebarBorder,
          color: textMain,
          boxShadow: isDarkUi
            ? '0 10px 32px rgba(0, 0, 0, 0.48)'
            : '0 6px 26px rgba(42, 31, 23, 0.12)',
        }}
      >
        <div className="flex h-full w-[86vw] max-w-[336px] shrink-0 flex-col lg:w-[272px]">
          {/* Editorial Header */}
          <div className="flex shrink-0 items-center justify-between px-4 pt-3.5 pb-2">
            <button
              type="button"
              tabIndex={open ? 0 : -1}
              onClick={() => {
                onSelectScreen('home');
                closeOnMobile();
              }}
              className="jv-focus font-serif-display min-h-[44px] border-0 bg-transparent px-1 py-0 text-left text-[25px] leading-none font-medium tracking-[-0.02em] lg:min-h-0"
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
              className="jv-hover jv-focus flex h-11 w-11 items-center justify-center rounded-full border-0 bg-transparent lg:h-8 lg:w-8"
              style={{ color: textMuted }}
            >
              <PanelLeftClose size={17} className="hidden lg:block" />
              <X size={18} className="lg:hidden" />
            </button>
          </div>

          {/* Primary Top Actions: New Chat at TOP + Search Pill */}
          <div className="shrink-0 space-y-2 px-3 pb-2.5">
            <button
              type="button"
              tabIndex={open ? 0 : -1}
              onClick={() => {
                onNewConversation();
                onSelectScreen('home');
                closeOnMobile();
              }}
              className="jv-press jv-focus flex h-10 w-full items-center justify-between rounded-xl border-0 px-3.5 text-[13.5px] font-semibold transition-transform"
              style={{
                backgroundColor: primaryCtaBg,
                color: primaryCtaFg,
                boxShadow: isDarkUi
                  ? '0 3px 12px rgba(0,0,0,0.38)'
                  : '0 2px 10px rgba(30,27,24,0.16)',
              }}
            >
              <span className="flex items-center gap-2">
                <SquarePen size={16} strokeWidth={2} />
                <span>New chat</span>
              </span>
              <span className="hidden text-[11px] font-medium opacity-60 lg:inline">Ctrl+N</span>
            </button>

            <label
              className="flex h-9 w-full items-center gap-2 rounded-xl px-3"
              style={{
                backgroundColor: dockControlBg,
                boxShadow: dockShadow,
              }}
            >
              <Search size={14} className="shrink-0 opacity-60" style={{ color: textMuted }} />
              <input
                ref={searchInputRef}
                tabIndex={open ? 0 : -1}
                aria-label="Search conversations"
                placeholder="Search chats…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="min-w-0 flex-1 border-0 bg-transparent text-[13px] outline-none placeholder:opacity-70"
                style={{ color: textMain }}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-0 bg-transparent"
                  style={{ color: textMuted }}
                >
                  <X size={13} />
                </button>
              )}
            </label>
          </div>

          {/* Balanced 4-column Workspace Quick Navigation */}
          <nav
            aria-label="Workspace"
            className="grid shrink-0 grid-cols-4 gap-1 px-3 pb-2"
          >
            {PRIMARY_NAV_ITEMS.map((item) => {
              const Icon = NAV_ICONS[item.id];
              const isActive = screen === item.id && !settingsOpen;
              return (
                <button
                  key={item.id}
                  type="button"
                  tabIndex={open ? 0 : -1}
                  onClick={() => {
                    onSelectScreen(item.id);
                    closeOnMobile();
                  }}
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

          {/* Direct Memories Page link */}
          <div className="shrink-0 px-3 pb-1.5">
            <button
              type="button"
              tabIndex={open ? 0 : -1}
              onClick={() => {
                onSelectScreen('memory');
                closeOnMobile();
              }}
              aria-current={screen === 'memory' && !settingsOpen ? 'page' : undefined}
              className="jv-hover jv-press jv-focus flex min-h-[44px] w-full items-center justify-between rounded-xl border-0 px-3 text-[13px] font-medium transition-colors md:min-h-[36px]"
              style={{
                backgroundColor:
                  screen === 'memory' && !settingsOpen
                    ? isVoiceDark
                      ? 'rgba(255,169,77,0.16)'
                      : 'var(--bg-subtle)'
                    : 'transparent',
                color:
                  screen === 'memory' && !settingsOpen
                    ? isVoiceDark
                      ? '#FFC24D'
                      : textMain
                    : textMuted,
              }}
            >
              <span className="flex items-center gap-2.5">
                <Brain size={16} strokeWidth={screen === 'memory' ? 2.2 : 1.85} />
                <span>Memories</span>
              </span>
              <span className="text-[11.5px] tabular-nums" style={{ color: textFaint }}>
                {memoryCount}
              </span>
            </button>
          </div>

          {/* Scrollable Pinned & Recents List */}
          <div ref={sidebarListScrollRef} className="min-h-0 flex-1 overflow-y-auto pt-1 pb-2">
            {/* Pinned Collapsible Group */}
            <button
              type="button"
              tabIndex={open ? 0 : -1}
              onClick={() => setPinnedExpanded((v) => !v)}
              aria-expanded={pinnedExpanded}
              className="jv-focus flex min-h-[36px] w-full items-center justify-between border-0 bg-transparent px-4 py-1 text-left text-[12px] font-semibold"
              style={{ color: textMuted }}
            >
              <span>Pinned</span>
              {pinnedExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            {pinnedExpanded && (
              <div className="space-y-0.5 pb-1.5">
                {filteredProjects.map((proj) => (
                  <button
                    key={proj.id}
                    type="button"
                    tabIndex={open ? 0 : -1}
                    onClick={() => {
                      onOpenProject(proj.id);
                      closeOnMobile();
                    }}
                    className="jv-hover jv-focus mx-2 flex min-h-[40px] w-[calc(100%-16px)] items-center gap-2.5 rounded-xl border-0 bg-transparent px-2.5 text-left text-[14px] font-normal transition-colors"
                    style={{ color: textMain }}
                  >
                    <span className="shrink-0" style={{ color: textMuted }}>
                      <StackedProjectsIcon size={16} />
                    </span>
                    <span className="min-w-0 flex-1 truncate">{proj.name}</span>
                  </button>
                ))}
                {grouped.pinned.map((conv) => renderConvRow(conv, true))}
              </div>
            )}

            {/* Recents Section */}
            <div className="flex items-center justify-between px-4 pt-2.5 pb-1">
              <span className="text-[12px] font-semibold" style={{ color: textMuted }}>
                Recents
              </span>
              <button
                type="button"
                tabIndex={open ? 0 : -1}
                onClick={() =>
                  setRecentSortMode((m) => (m === 'recent' ? 'active-only' : 'recent'))
                }
                aria-label={
                  recentSortMode === 'active-only' ? 'Show all chats' : 'Filter active chats'
                }
                title={recentSortMode === 'active-only' ? 'Showing active chats' : 'Filter chats'}
                className="jv-hover jv-focus flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent"
                style={{
                  color: recentSortMode === 'active-only' ? 'var(--accent-strong)' : textMuted,
                }}
              >
                <ListFilter size={15} />
              </button>
            </div>

            <div className="space-y-0.5 pb-3">
              {recentList.map((conv) => renderConvRow(conv, false))}

              {filteredConversations.length === 0 && filteredProjects.length === 0 && (
                <div
                  className="px-5 py-6 text-center text-[13px] font-medium"
                  style={{ color: textFaint }}
                >
                  No matching chats
                </div>
              )}
            </div>
          </div>

          {/* Claude-Style Bottom Footer: Desktop shows balanced Profile + Theme/Settings (New Chat is at top); Mobile adds circular Compose FAB */}
          <div
            className="flex shrink-0 items-center justify-between gap-2 border-t px-3 pt-2.5 pb-[calc(12px+env(safe-area-inset-bottom))]"
            style={{ borderColor: sidebarBorder }}
          >
            <button
              type="button"
              tabIndex={open ? 0 : -1}
              onClick={() => {
                onOpenSettings();
                closeOnMobile();
              }}
              className="jv-hover jv-focus flex min-w-0 flex-1 items-center gap-2.5 rounded-xl border-0 bg-transparent px-2 py-1.5 text-left transition-colors"
              style={{ color: textMain }}
            >
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full text-[12px] font-bold"
                style={{
                  backgroundColor: isDarkUi ? 'rgba(255,210,165,0.16)' : '#C5D9CD',
                  color: isDarkUi ? '#FFD2A5' : '#171717',
                }}
              >
                {userPhotoUrl ? (
                  <img
                    src={userPhotoUrl}
                    alt={userName?.trim() || 'Profile'}
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  userInitial
                )}
              </span>
              <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">
                {userName?.trim() || 'Settings'}
              </span>
            </button>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                tabIndex={open ? 0 : -1}
                onClick={onToggleTheme}
                aria-label={isDarkUi ? 'Switch to light mode' : 'Switch to dark mode'}
                title={isDarkUi ? 'Light mode' : 'Dark mode'}
                className="jv-hover jv-press jv-focus flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-0 bg-transparent"
                style={{ color: textMuted }}
              >
                {isDarkUi ? <Sun size={16} strokeWidth={1.9} /> : <Moon size={16} strokeWidth={1.9} />}
              </button>

              <button
                type="button"
                tabIndex={open ? 0 : -1}
                onClick={() => {
                  onOpenSettings();
                  closeOnMobile();
                }}
                aria-label="Open settings"
                title="Settings"
                className="jv-hover jv-press jv-focus flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-0 bg-transparent"
                style={{ color: settingsOpen ? 'var(--accent-strong)' : textMuted }}
              >
                <Settings size={16} strokeWidth={1.9} />
              </button>

              <button
                type="button"
                tabIndex={open ? 0 : -1}
                onClick={() => {
                  onNewConversation();
                  onSelectScreen('home');
                  closeOnMobile();
                }}
                aria-label="Compose new chat"
                title="New chat (Ctrl+N)"
                className="jv-press jv-focus flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-0 transition-transform lg:hidden"
                style={{
                  backgroundColor: primaryCtaBg,
                  color: primaryCtaFg,
                  boxShadow: isDarkUi
                    ? '0 4px 14px rgba(0,0,0,0.45)'
                    : '0 4px 12px rgba(30,27,24,0.22)',
                }}
              >
                <Pencil size={16} strokeWidth={2.1} />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Unified Reusable Chat Actions Menu (@floating-ui/react popover >=640px, drag-to-close bottom sheet <640px) */}
      <FloatingMenu
        menuId="sidebar-chat-actions"
        open={Boolean(openMenuConv && chatMenu)}
        onClose={closeChatMenu}
        anchorEl={chatMenu?.anchorEl}
        virtualPoint={chatMenu?.virtualPoint}
        returnFocusEl={chatMenu?.returnFocusEl}
        placement="bottom-end"
        width={220}
        maxHeight={420}
        ariaLabel={openMenuConv ? `Actions for ${openMenuConv.title}` : 'Chat actions'}
        sheetTitle={openMenuConv?.title}
        sheetSubtitle={
          openMenuConv
            ? `${openMenuConv.messages.length} ${openMenuConv.messages.length === 1 ? 'message' : 'messages'}${openMenuConv.updatedAt ? ` · ${formatChatMetaDate(openMenuConv.updatedAt)}` : ''}`
            : undefined
        }
        testId="chat-actions-menu"
        items={
          openMenuConv
            ? ([
                {
                  id: 'pin',
                  label: openMenuConv.pinned ? 'Unpin' : 'Pin',
                  icon: openMenuConv.pinned ? <PinOff size={15} /> : <Pin size={15} />,
                  onSelect: () => {
                    onTogglePinConversation(openMenuConv.id);
                    closeChatMenu();
                  },
                },
                {
                  id: 'rename',
                  label: 'Rename',
                  icon: <Pencil size={15} />,
                  onSelect: () => {
                    setRenamingConvId(openMenuConv.id);
                    setRenameDraft(openMenuConv.title);
                    closeChatMenu();
                  },
                },
                {
                  id: 'duplicate',
                  label: 'Duplicate',
                  icon: <Copy size={15} />,
                  onSelect: () => {
                    onDuplicateConversation(openMenuConv.id);
                    closeChatMenu();
                  },
                },
                {
                  id: 'copy-title',
                  label: 'Copy title',
                  icon: <Link2 size={15} />,
                  onSelect: () => {
                    void handleCopyTitle(openMenuConv);
                    closeChatMenu();
                  },
                },
                {
                  id: 'share',
                  label: 'Share',
                  icon: <Share2 size={15} />,
                  onSelect: () => {
                    void handleShareConversation(openMenuConv);
                    closeChatMenu();
                  },
                },
                {
                  id: 'export',
                  label: 'Export',
                  icon: <Download size={15} />,
                  onSelect: () => {
                    onExportConversation(openMenuConv.id);
                    closeChatMenu();
                  },
                },
                {
                  id: 'clear',
                  label: 'Clear messages',
                  icon: <RefreshCw size={15} />,
                  onSelect: () => {
                    setConfirmState({ kind: 'clear', convId: openMenuConv.id });
                    closeChatMenu();
                  },
                },
                {
                  id: 'delete',
                  label: 'Delete',
                  icon: <Trash2 size={15} />,
                  danger: true,
                  dividerBefore: true,
                  onSelect: () => {
                    setConfirmState({
                      kind: 'delete',
                      convId: openMenuConv.id,
                      title: openMenuConv.title,
                    });
                    closeChatMenu();
                  },
                },
              ] satisfies FloatingMenuItem[])
            : []
        }
      />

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
      className={`fixed right-0 bottom-0 left-0 z-30 grid h-[calc(3.5rem+env(safe-area-inset-bottom))] grid-cols-5 items-center border-0 px-3 pb-[env(safe-area-inset-bottom)] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] transition-[transform,opacity] duration-200 ease-out md:hidden ${
        hidden ? 'pointer-events-none translate-y-full opacity-0' : 'translate-y-0 opacity-100'
      }`}
      style={{
        backgroundColor: isVoiceDark ? voiceBg : 'var(--bg-editor)',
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
