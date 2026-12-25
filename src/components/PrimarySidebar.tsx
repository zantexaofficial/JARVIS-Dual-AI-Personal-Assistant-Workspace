import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AudioLines,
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
  formatChatRelativeTime,
  formatConversationShareText,
  LONG_PRESS_DURATION_MS,
  MOBILE_FOOTER_ITEMS,
  PRIMARY_NAV_ITEMS,
  shouldCancelLongPress,
} from '../utils/navigation.ts';
import { ConfirmModal } from './ConfirmModal.tsx';
import { Tooltip } from './Tooltip.tsx';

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
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [pinnedExpanded, setPinnedExpanded] = useState(true);
  const [recentSortMode, setRecentSortMode] = useState<'recent' | 'active-only'>('recent');
  const [openMenuConvId, setOpenMenuConvId] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<{
    top: number;
    left: number;
    flipUp: boolean;
  } | null>(null);
  const [sheetConvId, setSheetConvId] = useState<string | null>(null);
  const [sheetDragY, setSheetDragY] = useState(0);
  const [pressedConvId, setPressedConvId] = useState<string | null>(null);
  const [renamingConvId, setRenamingConvId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmState, setConfirmState] = useState<
    { kind: 'clear'; convId: string } | { kind: 'delete'; convId: string; title: string } | null
  >(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const drawerTouchRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickConvRef = useRef<string | null>(null);
  const sheetTouchStartYRef = useRef<number | null>(null);
  const menuPortalRef = useRef<HTMLDivElement>(null);
  const menuTriggerRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const sidebarListScrollRef = useRef<HTMLDivElement>(null);

  const isVoiceDark = screen === 'live-voice' && effectiveTheme === 'dark';
  const isDarkUi = effectiveTheme === 'dark';

  const openMenuConv = useMemo(
    () => (openMenuConvId ? conversations.find((c) => c.id === openMenuConvId) || null : null),
    [openMenuConvId, conversations],
  );

  const sheetConv = useMemo(
    () => (sheetConvId ? conversations.find((c) => c.id === sheetConvId) || null : null),
    [sheetConvId, conversations],
  );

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

  const closeDesktopMenu = () => {
    setOpenMenuConvId(null);
    setMenuPosition(null);
  };

  const computeDesktopMenuPosition = (triggerEl: HTMLElement) => {
    const rect = triggerEl.getBoundingClientRect();
    const menuWidth = 200;
    const estimatedMenuHeight = 328;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const flipUp = spaceBelow < estimatedMenuHeight && spaceAbove > spaceBelow;
    const preferredLeft = rect.right - menuWidth;
    const left = Math.max(8, Math.min(vw - menuWidth - 8, preferredLeft));
    const top = flipUp
      ? Math.max(8, rect.top - 6)
      : Math.min(vh - estimatedMenuHeight - 8, rect.bottom + 6);
    return { top, left, flipUp };
  };

  useEffect(() => {
    if (!openMenuConvId) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (menuPortalRef.current?.contains(target)) return;
      const trigger = menuTriggerRefs.current.get(openMenuConvId);
      if (trigger?.contains(target)) return;
      closeDesktopMenu();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const trigger = menuTriggerRefs.current.get(openMenuConvId);
        closeDesktopMenu();
        trigger?.focus();
      }
    };
    const onViewportChange = () => closeDesktopMenu();
    const scroller = sidebarListScrollRef.current;
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onViewportChange);
    scroller?.addEventListener('scroll', onViewportChange, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onViewportChange);
      scroller?.removeEventListener('scroll', onViewportChange);
    };
  }, [openMenuConvId]);

  useEffect(() => {
    if (!sheetConvId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSheetConvId(null);
        setSheetDragY(0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sheetConvId]);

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

  const closeActionSheet = () => {
    setSheetConvId(null);
    setSheetDragY(0);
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
                // Allow touch long-press / mobile devices to open the Liquid Glass action sheet cleanly
                if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                  e.preventDefault();
                  setSheetConvId(conv.id);
                  setSheetDragY(0);
                }
              }}
              onTouchStart={(e) => {
                const t = e.touches[0];
                if (!t) return;
                clearLongPress();
                suppressClickConvRef.current = null;
                longPressStartRef.current = { x: t.clientX, y: t.clientY };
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
                  setOpenMenuConvId(null);
                  setSheetDragY(0);
                  setSheetConvId(conv.id);
                }, LONG_PRESS_DURATION_MS);
              }}
              onTouchMove={(e) => {
                const start = longPressStartRef.current;
                const t = e.touches[0];
                if (!start || !t) return;
                if (shouldCancelLongPress(start, { x: t.clientX, y: t.clientY })) {
                  clearLongPress();
                }
              }}
              onTouchEnd={() => clearLongPress()}
              onTouchCancel={() => clearLongPress()}
              onClick={() => {
                if (suppressClickConvRef.current === conv.id) {
                  suppressClickConvRef.current = null;
                  return;
                }
                onSelectConversation(conv.id);
                onSelectScreen('home');
                closeOnMobile();
              }}
              className="jv-focus flex min-h-[42px] min-w-0 flex-1 items-center gap-2.5 border-0 bg-transparent p-0 text-left text-[14.5px] text-inherit select-none"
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
              <span className="min-w-0 flex-1 truncate">{conv.title}</span>
              {!showChatIcon && conv.pinned && (
                <Pin size={12} className="shrink-0 opacity-65" style={{ color: 'var(--accent-strong)' }} />
              )}
              {formatChatRelativeTime(conv.updatedAt) && (
                <span
                  className={`shrink-0 text-[11px] font-medium tabular-nums transition-opacity ${
                    isMenuOpen ? 'opacity-0' : 'opacity-60 group-hover:opacity-0 group-focus-within:opacity-0'
                  }`}
                  style={{ color: textFaint }}
                >
                  {formatChatRelativeTime(conv.updatedAt)}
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
              onClick={(e) => {
                e.stopPropagation();
                if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                  setSheetDragY(0);
                  setSheetConvId(conv.id);
                  return;
                }
                if (isMenuOpen) {
                  closeDesktopMenu();
                } else {
                  setMenuPosition(computeDesktopMenuPosition(e.currentTarget));
                  setOpenMenuConvId(conv.id);
                }
              }}
              className={`jv-focus flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-0 transition-opacity ${
                isActive || isMenuOpen
                  ? 'opacity-90'
                  : 'opacity-50 lg:opacity-35 lg:group-hover:opacity-95 lg:group-focus-within:opacity-100 hover:!opacity-100'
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
        className={`fixed inset-0 z-40 bg-black/30 backdrop-blur-[1px] transition-opacity duration-300 ease-out lg:hidden ${
          open ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        onClick={onCloseSidebar}
        aria-hidden="true"
      />

      {/* Desktop Collapsed Mini Icon Rail (visible only on lg+ when sidebar is closed) */}
      {!open && (
        <nav
          aria-label="Sidebar quick rail"
          className="relative z-20 my-2.5 ml-2.5 hidden w-[58px] shrink-0 flex-col items-center justify-between rounded-[24px] border py-3 transition-all duration-200 lg:flex"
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
      )}

      {/* Expanded Desktop Sidebar & Mobile Slide-Over Drawer */}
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
            : 'pointer-events-none w-[86vw] max-w-[336px] -translate-x-full border-transparent opacity-0 lg:hidden'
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
          {/* Editorial Header */}
          <div className="flex shrink-0 items-center justify-between px-4 pt-3.5 pb-2">
            <button
              type="button"
              tabIndex={open ? 0 : -1}
              onClick={() => {
                onSelectScreen('home');
                closeOnMobile();
              }}
              className="jv-focus font-serif-display border-0 bg-transparent px-1 py-0 text-left text-[25px] leading-none font-medium tracking-[-0.02em]"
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

      {/* Desktop Conversation Actions Portal Menu (never clipped by sidebar scroll containers) */}
      {openMenuConv &&
        menuPosition &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuPortalRef}
            role="menu"
            aria-label={`Actions for ${openMenuConv.title}`}
            onClick={(e) => e.stopPropagation()}
            className="jv-menu-pop fixed z-[140] w-[200px] max-h-[calc(100vh-16px)] overflow-y-auto rounded-2xl border p-1.5"
            style={{
              top: `${menuPosition.top}px`,
              left: `${menuPosition.left}px`,
              transform: menuPosition.flipUp ? 'translateY(-100%)' : undefined,
              transformOrigin: menuPosition.flipUp ? 'bottom right' : 'top right',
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
                onTogglePinConversation(openMenuConv.id);
                closeDesktopMenu();
              }}
              className="jv-hover jv-focus flex h-9 w-full items-center gap-2.5 rounded-xl border-0 bg-transparent px-2.5 text-left text-[13px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              {openMenuConv.pinned ? <PinOff size={14} /> : <Pin size={14} />}
              {openMenuConv.pinned ? 'Unpin' : 'Pin'}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setRenamingConvId(openMenuConv.id);
                setRenameDraft(openMenuConv.title);
                closeDesktopMenu();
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
                onDuplicateConversation(openMenuConv.id);
                closeDesktopMenu();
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
                void handleCopyTitle(openMenuConv);
                closeDesktopMenu();
              }}
              className="jv-hover jv-focus flex h-9 w-full items-center gap-2.5 rounded-xl border-0 bg-transparent px-2.5 text-left text-[13px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              <Link2 size={14} /> Copy title
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                void handleShareConversation(openMenuConv);
                closeDesktopMenu();
              }}
              className="jv-hover jv-focus flex h-9 w-full items-center gap-2.5 rounded-xl border-0 bg-transparent px-2.5 text-left text-[13px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              <Share2 size={14} /> Share
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onExportConversation(openMenuConv.id);
                closeDesktopMenu();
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
                setConfirmState({ kind: 'clear', convId: openMenuConv.id });
                closeDesktopMenu();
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
                setConfirmState({
                  kind: 'delete',
                  convId: openMenuConv.id,
                  title: openMenuConv.title,
                });
                closeDesktopMenu();
              }}
              className="jv-hover jv-focus flex h-9 w-full items-center gap-2.5 rounded-xl border-0 bg-transparent px-2.5 text-left text-[13px] font-bold"
              style={{ color: 'var(--status-danger)' }}
            >
              <Trash2 size={14} /> Delete
            </button>
          </div>,
          document.body,
        )}

      {/* Mobile Touch-Hold iOS Liquid Glass Action Sheet */}
      {sheetConv &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Options for ${sheetConv.title}`}
            className="fixed inset-0 z-[120] flex items-end justify-center bg-black/38 px-3 pt-12 pb-[calc(14px+env(safe-area-inset-bottom))] backdrop-blur-[3px] transition-opacity"
            onClick={closeActionSheet}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              onTouchStart={(e) => {
                const t = e.touches[0];
                if (t) sheetTouchStartYRef.current = t.clientY;
              }}
              onTouchMove={(e) => {
                const startY = sheetTouchStartYRef.current;
                const t = e.touches[0];
                if (startY === null || !t) return;
                const dy = t.clientY - startY;
                if (dy > 0) setSheetDragY(dy);
              }}
              onTouchEnd={() => {
                if (sheetDragY > 68) {
                  closeActionSheet();
                } else {
                  setSheetDragY(0);
                }
                sheetTouchStartYRef.current = null;
              }}
              className="liquid-island-glass liquid-sheet-in relative w-full max-w-[420px] overflow-hidden rounded-[28px] px-4 pt-2.5 pb-4"
              style={{
                color: 'var(--text-primary)',
                transform: sheetDragY > 0 ? `translate3d(0, ${sheetDragY}px, 0)` : undefined,
                transition: sheetDragY === 0 ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
              }}
            >
              {/* Drag Handle */}
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-current opacity-20" />

              {/* Header */}
              <div className="mb-3.5 flex items-start justify-between gap-3 px-1">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {sheetConv.pinned && (
                      <Pin size={13} className="shrink-0" style={{ color: 'var(--accent-strong)' }} />
                    )}
                    <h3 className="truncate text-[15.5px] font-semibold tracking-[-0.01em]">
                      {sheetConv.title}
                    </h3>
                  </div>
                  <p className="mt-0.5 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    {sheetConv.messages.length}{' '}
                    {sheetConv.messages.length === 1 ? 'message' : 'messages'}
                    {sheetConv.updatedAt ? ` · ${formatChatMetaDate(sheetConv.updatedAt)}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeActionSheet}
                  aria-label="Close chat options"
                  className="jv-press jv-focus flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-0"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <X size={15} />
                </button>
              </div>

              {/* 4-Up Quick Actions Grid */}
              <div className="mb-3 grid grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onTogglePinConversation(sheetConv.id);
                    closeActionSheet();
                  }}
                  className="jv-press jv-focus flex flex-col items-center justify-center gap-1.5 rounded-2xl border py-3 text-[11.5px] font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-card-solid)',
                    borderColor: 'var(--border-card)',
                    color: sheetConv.pinned ? 'var(--accent-strong)' : 'var(--text-primary)',
                  }}
                >
                  {sheetConv.pinned ? <PinOff size={18} /> : <Pin size={18} />}
                  <span>{sheetConv.pinned ? 'Unpin' : 'Pin'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setRenamingConvId(sheetConv.id);
                    setRenameDraft(sheetConv.title);
                    closeActionSheet();
                  }}
                  className="jv-press jv-focus flex flex-col items-center justify-center gap-1.5 rounded-2xl border py-3 text-[11.5px] font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-card-solid)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Pencil size={18} />
                  <span>Rename</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onDuplicateConversation(sheetConv.id);
                    closeActionSheet();
                  }}
                  className="jv-press jv-focus flex flex-col items-center justify-center gap-1.5 rounded-2xl border py-3 text-[11.5px] font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-card-solid)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Copy size={18} />
                  <span>Duplicate</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    void handleShareConversation(sheetConv);
                    closeActionSheet();
                  }}
                  className="jv-press jv-focus flex flex-col items-center justify-center gap-1.5 rounded-2xl border py-3 text-[11.5px] font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-card-solid)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Share2 size={18} />
                  <span>Share</span>
                </button>
              </div>

              {/* Secondary Grouped List */}
              <div
                className="overflow-hidden rounded-2xl border"
                style={{
                  backgroundColor: 'var(--bg-card-solid)',
                  borderColor: 'var(--border-card)',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyTitle(sheetConv);
                    closeActionSheet();
                  }}
                  className="jv-hover jv-focus flex h-11 w-full items-center gap-3 border-0 border-b bg-transparent px-3.5 text-left text-[13.5px] font-semibold"
                  style={{
                    borderColor: 'var(--border-soft)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Link2 size={16} style={{ color: 'var(--text-muted)' }} />
                  <span>Copy title</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onExportConversation(sheetConv.id);
                    closeActionSheet();
                  }}
                  className="jv-hover jv-focus flex h-11 w-full items-center gap-3 border-0 border-b bg-transparent px-3.5 text-left text-[13.5px] font-semibold"
                  style={{
                    borderColor: 'var(--border-soft)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Download size={16} style={{ color: 'var(--text-muted)' }} />
                  <span>Export conversation</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmState({ kind: 'clear', convId: sheetConv.id });
                    closeActionSheet();
                  }}
                  className="jv-hover jv-focus flex h-11 w-full items-center gap-3 border-0 bg-transparent px-3.5 text-left text-[13.5px] font-semibold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <RefreshCw size={16} style={{ color: 'var(--text-muted)' }} />
                  <span>Clear messages</span>
                </button>
              </div>

              {/* Separate Destructive Action */}
              <button
                type="button"
                onClick={() => {
                  setConfirmState({ kind: 'delete', convId: sheetConv.id, title: sheetConv.title });
                  closeActionSheet();
                }}
                className="jv-hover jv-press jv-focus mt-2.5 flex h-11 w-full items-center justify-center gap-2 rounded-2xl border text-[13.5px] font-bold"
                style={{
                  backgroundColor: 'var(--bg-card-solid)',
                  borderColor: 'var(--status-danger-border)',
                  color: 'var(--status-danger)',
                }}
              >
                <Trash2 size={16} />
                <span>Delete chat</span>
              </button>
            </div>
          </div>,
          document.body,
        )}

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
        boxShadow:
          effectiveTheme === 'dark'
            ? '0 -1px 0 rgba(255,255,255,0.06)'
            : '0 -1px 0 var(--border-soft)',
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
