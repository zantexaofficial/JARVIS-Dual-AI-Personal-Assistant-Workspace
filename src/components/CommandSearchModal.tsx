import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AudioLines,
  CalendarClock,
  Code2,
  CornerDownLeft,
  Copy,
  FileText,
  Folder,
  MessageCircle,
  MessageCirclePlus,
  MoreHorizontal,
  Pin,
  PinOff,
  Settings,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatAttachment, Conversation, Project } from '../types.ts';
import {
  buildCommandSearchResults,
  COMMAND_SEARCH_TABS,
  cycleCommandSearchTab,
  type CommandActionId,
  type CommandSearchItem,
  type CommandSearchTab,
} from '../utils/commandSearch.ts';

const StackedProjectsIcon: React.FC<{ size?: number }> = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <rect
      x="3.2"
      y="5.2"
      width="9.4"
      height="11.2"
      rx="2"
      transform="rotate(-8 7.9 10.8)"
      stroke="currentColor"
      strokeWidth="1.45"
    />
    <rect
      x="7.4"
      y="3.6"
      width="9.4"
      height="11.2"
      rx="2"
      fill="var(--cmd-surface, transparent)"
      stroke="currentColor"
      strokeWidth="1.45"
    />
  </svg>
);

export interface CommandSearchModalProps {
  open: boolean;
  query: string;
  effectiveTheme: 'light' | 'dark';
  conversations: Conversation[];
  projects: Project[];
  onQueryChange: (q: string) => void;
  onClose: () => void;
  onSelectSession: (convId: string, openRightTasks?: boolean) => void;
  onSelectProject: (projectId: string, filePath?: string) => void;
  onSelectArtifact: (convId: string, attachment: ChatAttachment) => void;
  onRunAction: (action: CommandActionId) => void;
  onTogglePinSession?: (convId: string) => void;
  onDeleteSession?: (convId: string) => void;
  onShowNotice?: (notice: {
    title: string;
    message?: string;
    tone?: 'accent' | 'success' | 'info';
  }) => void;
}

export const CommandSearchModal: React.FC<CommandSearchModalProps> = ({
  open,
  query,
  effectiveTheme,
  conversations,
  projects,
  onQueryChange,
  onClose,
  onSelectSession,
  onSelectProject,
  onSelectArtifact,
  onRunAction,
  onTogglePinSession,
  onDeleteSession,
  onShowNotice,
}) => {
  const [activeTab, setActiveTab] = useState<CommandSearchTab>('all');
  const [filterBarOpen, setFilterBarOpen] = useState(false);
  const [filterPinnedOnly, setFilterPinnedOnly] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [actionMenuId, setActionMenuId] = useState<string | null>(null);
  const [actionMenuPos, setActionMenuPos] = useState<{
    top: number;
    left: number;
    flipUp: boolean;
  } | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const actionTriggerRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const actionMenuRef = useRef<HTMLDivElement>(null);
  const resultsScrollRef = useRef<HTMLDivElement>(null);
  const isDark = effectiveTheme === 'dark';

  const closeActionMenu = () => {
    setActionMenuId(null);
    setActionMenuPos(null);
  };

  const openActionMenuFor = (itemId: string, triggerEl?: HTMLButtonElement | null) => {
    const el = triggerEl ?? actionTriggerRefs.current.get(itemId);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const menuWidth = 176;
    const estimatedHeight = 164;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const spaceBelow = vh - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const flipUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const left = Math.max(8, Math.min(vw - menuWidth - 8, rect.right - menuWidth));
    const top = flipUp ? Math.max(8, rect.top - 6) : Math.min(vh - estimatedHeight - 8, rect.bottom + 6);
    setActionMenuPos({ top, left, flipUp });
    setActionMenuId(itemId);
  };

  useEffect(() => {
    if (!open) {
      closeActionMenu();
      return;
    }
    setActiveIndex(0);
    closeActionMenu();
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [open]);

  useEffect(() => {
    if (!actionMenuId) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (actionMenuRef.current?.contains(target)) return;
      const trigger = actionTriggerRefs.current.get(actionMenuId);
      if (trigger?.contains(target)) return;
      closeActionMenu();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeActionMenu();
      }
    };
    const onScrollOrResize = () => closeActionMenu();
    const scroller = resultsScrollRef.current;
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onScrollOrResize);
    scroller?.addEventListener('scroll', onScrollOrResize, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onScrollOrResize);
      scroller?.removeEventListener('scroll', onScrollOrResize);
    };
  }, [actionMenuId]);

  const grouped = useMemo(
    () =>
      buildCommandSearchResults({
        conversations,
        projects,
        query,
        tab: activeTab,
        filterPinnedOnly,
      }),
    [conversations, projects, query, activeTab, filterPinnedOnly],
  );

  // Clamp activeIndex cleanly when filtered list changes
  useEffect(() => {
    if (grouped.flat.length === 0) {
      setActiveIndex(0);
    } else if (activeIndex >= grouped.flat.length) {
      setActiveIndex(0);
    }
  }, [grouped.flat.length, activeIndex]);

  // Keep active row scrolled into view on keyboard navigation
  useEffect(() => {
    const activeItem = grouped.flat[activeIndex];
    if (!activeItem) return;
    const node = rowRefs.current.get(activeItem.id);
    node?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, grouped.flat]);

  const executeItem = (item: CommandSearchItem) => {
    setActionMenuId(null);
    if (item.kind === 'action' && item.actionId) {
      onRunAction(item.actionId);
      onClose();
      return;
    }
    if (item.kind === 'session' && item.convId) {
      onSelectSession(item.convId, false);
      onClose();
      return;
    }
    if (item.kind === 'scheduled' && item.convId) {
      onSelectSession(item.convId, true);
      onClose();
      return;
    }
    if ((item.kind === 'project' || item.kind === 'code') && item.projectId) {
      onSelectProject(item.projectId, item.filePath);
      onClose();
      return;
    }
    if (item.kind === 'artifact' && item.convId && item.attachment) {
      onSelectArtifact(item.convId, item.attachment);
      onClose();
    }
  };

  const handleCopyTitle = async (item: CommandSearchItem) => {
    try {
      await navigator.clipboard.writeText(item.title);
      onShowNotice?.({ title: 'Title copied', message: item.title, tone: 'success' });
    } catch {
      onShowNotice?.({ title: 'Could not copy title', tone: 'info' });
    }
    setActionMenuId(null);
  };

  // Keyboard shortcuts wired to match the footer hints exactly
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (actionMenuId) {
          setActionMenuId(null);
        } else {
          onClose();
        }
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        onRunAction('new-session');
        onClose();
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActionMenuId(null);
        if (grouped.flat.length > 0) {
          setActiveIndex((i) => (i + 1) % grouped.flat.length);
        }
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActionMenuId(null);
        if (grouped.flat.length > 0) {
          setActiveIndex((i) => (i - 1 + grouped.flat.length) % grouped.flat.length);
        }
        return;
      }

      if (e.key === 'ArrowRight' && query.length === 0) {
        e.preventDefault();
        setActionMenuId(null);
        setActiveTab((t) => cycleCommandSearchTab(t, 1));
        setActiveIndex(0);
        return;
      }

      if (e.key === 'ArrowLeft' && query.length === 0) {
        e.preventDefault();
        setActionMenuId(null);
        setActiveTab((t) => cycleCommandSearchTab(t, -1));
        setActiveIndex(0);
        return;
      }

      if (e.key === '/' && query.length === 0 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setFilterBarOpen((v) => !v);
        return;
      }

      if (e.key === 'Enter' && e.altKey) {
        e.preventDefault();
        const active = grouped.flat[activeIndex];
        if (active) {
          setActionMenuId((cur) => (cur === active.id ? null : active.id));
        }
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        const active = grouped.flat[activeIndex];
        if (active) {
          executeItem(active);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, grouped.flat, activeIndex, query, actionMenuId, onClose, onRunAction]);

  if (!open || typeof document === 'undefined') return null;

  const surfaceBg = isDark ? '#1A1410' : '#FFFFFF';
  const surfaceBorder = isDark ? 'rgba(255, 232, 210, 0.14)' : 'rgba(24, 22, 20, 0.08)';
  const dividerColor = isDark ? 'rgba(255, 232, 210, 0.09)' : 'rgba(24, 22, 20, 0.07)';
  const activeTabBg = isDark ? 'rgba(255, 232, 210, 0.12)' : '#EAEAEA';
  const activeRowBg = isDark ? 'rgba(255, 232, 210, 0.1)' : '#EAEAEA';
  const keycapBg = isDark ? 'rgba(255, 232, 210, 0.08)' : '#FFFFFF';
  const keycapBorder = isDark ? 'rgba(255, 232, 210, 0.18)' : '#DDDDDD';
  const enterKeyBg = isDark ? '#F5E7D7' : '#141414';
  const enterKeyFg = isDark ? '#17110D' : '#FFFFFF';
  const textMain = isDark ? '#FFF2E3' : '#1F1F1F';
  const textMuted = isDark ? '#B7A290' : '#6B6B6B';
  const sectionLabelColor = isDark ? '#9E8978' : '#7D7D7D';

  const renderItemIcon = (item: CommandSearchItem) => {
    switch (item.kind) {
      case 'session':
        return <MessageCircle size={17} strokeWidth={1.75} style={{ color: textMain }} />;
      case 'project':
        return (
          <span style={{ color: textMain }}>
            <StackedProjectsIcon size={18} />
          </span>
        );
      case 'artifact':
        return (
          <FileText
            size={17}
            strokeWidth={1.8}
            style={{ color: item.badgeColor || '#2563EB' }}
          />
        );
      case 'code':
        return (
          <Code2
            size={17}
            strokeWidth={1.8}
            style={{ color: item.badgeColor || '#2563EB' }}
          />
        );
      case 'scheduled':
        return (
          <CalendarClock
            size={17}
            strokeWidth={1.8}
            style={{ color: item.badgeColor || textMuted }}
          />
        );
      case 'action':
        if (item.actionId === 'open-projects') {
          return <Folder size={17} strokeWidth={1.75} style={{ color: textMain }} />;
        }
        if (item.actionId === 'open-live-voice') {
          return <AudioLines size={17} strokeWidth={1.75} style={{ color: textMain }} />;
        }
        if (item.actionId === 'open-settings') {
          return <Settings size={17} strokeWidth={1.75} style={{ color: textMain }} />;
        }
        return <MessageCirclePlus size={18} strokeWidth={1.75} style={{ color: textMain }} />;
    }
  };

  const renderSection = (label: string, items: CommandSearchItem[]) => {
    if (items.length === 0) return null;
    return (
      <div className="mb-2.5 last:mb-0">
        <div
          className="px-3.5 pt-2 pb-1.5 text-[12px] font-medium tracking-[-0.005em]"
          style={{ color: sectionLabelColor }}
        >
          {label}
        </div>
        <div className="space-y-0.5">
          {items.map((item) => {
            const flatIdx = grouped.flat.indexOf(item);
            const isActive = flatIdx === activeIndex;
            const isMenuOpen = actionMenuId === item.id;
            const hasInlineActions =
              item.kind === 'session' || item.kind === 'project' || item.kind === 'code' || item.kind === 'artifact';

            return (
              <div
                key={item.id}
                ref={(el) => {
                  if (el) rowRefs.current.set(item.id, el);
                  else rowRefs.current.delete(item.id);
                }}
                onMouseEnter={() => setActiveIndex(flatIdx)}
                className="relative"
              >
                <div
                  className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[12px] px-3.5 transition-colors duration-100"
                  style={{
                    backgroundColor: isActive ? activeRowBg : 'transparent',
                    color: textMain,
                  }}
                  onClick={() => executeItem(item)}
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                    {renderItemIcon(item)}
                  </span>

                  <span className="min-w-0 flex-1 truncate text-[14.5px] font-normal tracking-[-0.01em]">
                    <span>{item.title}</span>
                    {item.meta && (
                      <span
                        className="ml-1.5 text-[13.5px] font-normal"
                        style={{ color: textMuted }}
                      >
                        · {item.meta}
                      </span>
                    )}
                  </span>

                  {isActive && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      {hasInlineActions && (
                        <button
                          ref={(el) => {
                            if (el) actionTriggerRefs.current.set(item.id, el);
                            else actionTriggerRefs.current.delete(item.id);
                          }}
                          type="button"
                          aria-label={`Actions for ${item.title}`}
                          aria-haspopup="menu"
                          aria-expanded={isMenuOpen}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isMenuOpen) closeActionMenu();
                            else openActionMenuFor(item.id, e.currentTarget);
                          }}
                          className="jv-focus flex h-[26px] w-[26px] items-center justify-center rounded-[7px] border-0 bg-transparent transition-colors hover:bg-black/10 dark:hover:bg-white/10"
                          style={{ color: textMain }}
                        >
                          <MoreHorizontal size={16} />
                        </button>
                      )}
                      <span
                        aria-hidden="true"
                        className="flex h-[26px] w-[26px] items-center justify-center rounded-[7px]"
                        style={{
                          backgroundColor: enterKeyBg,
                          color: enterKeyFg,
                        }}
                      >
                        <CornerDownLeft size={13} strokeWidth={2.2} />
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderKeycap = (label: React.ReactNode) => (
    <span
      className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-[6px] border px-1.5 text-[11px] leading-none font-medium"
      style={{
        backgroundColor: keycapBg,
        borderColor: keycapBorder,
        color: textMuted,
      }}
    >
      {label}
    </span>
  );

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Search workspace"
      className="fixed inset-0 z-[110] flex items-stretch justify-center bg-black/32 p-0 backdrop-blur-[2px] sm:items-start sm:px-4 sm:pt-[11vh]"
      onClick={() => {
        if (actionMenuId) setActionMenuId(null);
        else onClose();
      }}
    >
      <div
        onClick={(e) => {
          e.stopPropagation();
          if (actionMenuId) setActionMenuId(null);
        }}
        className="jv-modal-reveal flex h-full max-h-full w-full flex-col overflow-hidden rounded-none border-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:h-auto sm:max-h-[82vh] sm:max-w-[660px] sm:rounded-[22px] sm:border sm:pt-0 sm:pb-0"
        style={{
          backgroundColor: surfaceBg,
          borderColor: surfaceBorder,
          color: textMain,
          boxShadow: isDark
            ? '0 28px 70px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 232, 210, 0.06)'
            : '0 24px 64px rgba(15, 12, 10, 0.18), 0 4px 16px rgba(15, 12, 10, 0.06)',
        }}
      >
        {/* Header: Borderless Search Input + Close Button */}
        <div className="flex shrink-0 items-center gap-3 px-4 pt-4 pb-2.5 sm:px-6">
          <input
            ref={inputRef}
            autoFocus
            aria-label="Search conversations, projects, files, and code"
            placeholder="Search"
            value={query}
            onChange={(e) => {
              onQueryChange(e.target.value);
              setActiveIndex(0);
            }}
            className="min-w-0 flex-1 border-0 bg-transparent text-[17px] leading-snug font-normal tracking-[-0.01em] outline-none placeholder:opacity-55"
            style={{ color: textMain }}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                onQueryChange('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search query"
              className="jv-hover flex h-7 items-center rounded-lg border-0 bg-transparent px-2 text-[12px] font-medium"
              style={{ color: textMuted }}
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="jv-hover jv-focus flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-0 bg-transparent"
            style={{ color: textMuted }}
          >
            <X size={19} strokeWidth={1.7} />
          </button>
        </div>

        {/* Category Filter Tabs */}
        <div
          className="no-scrollbar flex shrink-0 items-center gap-0.5 overflow-x-auto border-b px-4 pr-5 pb-3 sm:gap-1 sm:px-5"
          style={{ borderColor: dividerColor }}
        >
          {COMMAND_SEARCH_TABS.map((tab) => {
            const on = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setActiveIndex(0);
                  setActionMenuId(null);
                  inputRef.current?.focus();
                }}
                className="jv-focus shrink-0 rounded-[9px] border-0 px-2 py-1.5 text-[13px] leading-none whitespace-nowrap transition-colors sm:px-2.5 sm:text-[13.5px]"
                style={{
                  backgroundColor: on ? activeTabBg : 'transparent',
                  color: on ? textMain : textMuted,
                  fontWeight: on ? 500 : 400,
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Optional Quick Filter Bar (toggled via "/" or Filters footer button) */}
        {filterBarOpen && (
          <div
            className="flex shrink-0 items-center gap-2 border-b px-5 py-2 text-[12.5px]"
            style={{ borderColor: dividerColor, color: textMuted }}
          >
            <SlidersHorizontal size={13} />
            <button
              type="button"
              onClick={() => {
                setFilterPinnedOnly((v) => !v);
                setActiveIndex(0);
              }}
              className="rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-colors"
              style={{
                backgroundColor: filterPinnedOnly ? activeTabBg : 'transparent',
                borderColor: filterPinnedOnly ? surfaceBorder : dividerColor,
                color: filterPinnedOnly ? textMain : textMuted,
              }}
            >
              Pinned & attention only
            </button>
            {filterPinnedOnly && (
              <button
                type="button"
                onClick={() => setFilterPinnedOnly(false)}
                className="border-0 bg-transparent px-1 text-[12px] underline"
                style={{ color: textMuted }}
              >
                Reset
              </button>
            )}
          </div>
        )}

        {/* Grouped Results List */}
        <div ref={resultsScrollRef} className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2.5 sm:px-3">
          {renderSection('Needs attention', grouped.attention)}
          {renderSection('Recents', grouped.recents)}
          {renderSection('Actions', grouped.actions)}

          {grouped.attention.length === 0 && grouped.recents.length === 0 && (
            <div
              className="px-4 py-6 text-center text-[13px]"
              style={{ color: textMuted }}
            >
              {query.trim()
                ? `No matching results for “${query.trim()}”`
                : `No ${activeTab === 'all' ? 'items' : activeTab} yet`}
            </div>
          )}
        </div>

        {/* Keyboard Shortcuts Footer Bar (desktop / tablet) */}
        <div
          className="hidden shrink-0 items-center justify-between gap-4 border-t px-5 py-2.5 text-[12px] sm:flex"
          style={{ borderColor: dividerColor, color: textMuted }}
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1.5 border-0 bg-transparent p-0 text-[12px]"
              style={{ color: textMuted }}
            >
              <span>Close</span>
              {renderKeycap('Esc')}
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab((t) => cycleCommandSearchTab(t, 1));
                setActiveIndex(0);
              }}
              className="flex items-center gap-1.5 border-0 bg-transparent p-0 text-[12px]"
              style={{ color: textMuted }}
            >
              <span>Change type</span>
              <span className="flex items-center gap-1">
                {renderKeycap('←')}
                {renderKeycap('→')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setFilterBarOpen((v) => !v)}
              className="flex items-center gap-1.5 border-0 bg-transparent p-0 text-[12px]"
              style={{ color: filterBarOpen ? textMain : textMuted }}
            >
              <span>Filters</span>
              {renderKeycap('/')}
            </button>

            <button
              type="button"
              onClick={() => {
                const active = grouped.flat[activeIndex];
                if (active) setActionMenuId((cur) => (cur === active.id ? null : active.id));
              }}
              className="flex items-center gap-1.5 border-0 bg-transparent p-0 text-[12px]"
              style={{ color: textMuted }}
            >
              <span>Actions</span>
              <span className="flex items-center gap-1">
                {renderKeycap('Alt')}
                {renderKeycap('↵')}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onRunAction('new-session');
              onClose();
            }}
            className="flex shrink-0 items-center gap-1.5 border-0 bg-transparent p-0 text-[12px]"
            style={{ color: textMuted }}
          >
            <span>Compose</span>
            {renderKeycap('Tab')}
          </button>
        </div>
      </div>

      {/* Portal Row Actions Popover (never clipped by modal scroller) */}
      {(() => {
        if (!actionMenuId || !actionMenuPos) return null;
        const menuItem = grouped.flat.find((it) => it.id === actionMenuId);
        if (!menuItem) return null;
        const menuPinned = Boolean(
          menuItem.convId && conversations.find((c) => c.id === menuItem.convId)?.pinned,
        );
        return (
          <div
            ref={actionMenuRef}
            role="menu"
            onClick={(e) => e.stopPropagation()}
            className="fixed z-[150] w-44"
            style={{
              top: `${actionMenuPos.top}px`,
              left: `${actionMenuPos.left}px`,
              transform: actionMenuPos.flipUp ? 'translateY(-100%)' : undefined,
            }}
          >
            <div
              className="jv-menu-pop w-full overflow-y-auto overscroll-contain rounded-xl border p-1"
              style={{
                transformOrigin: actionMenuPos.flipUp ? 'bottom right' : 'top right',
                maxHeight: `${Math.max(120, actionMenuPos.flipUp ? actionMenuPos.top - 10 : (typeof window !== 'undefined' ? window.innerHeight : 800) - actionMenuPos.top - 10)}px`,
                backgroundColor: surfaceBg,
                borderColor: surfaceBorder,
                boxShadow: isDark
                  ? '0 14px 36px rgba(0,0,0,0.6)'
                  : '0 12px 30px rgba(0,0,0,0.14)',
                color: textMain,
              }}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => executeItem(menuItem)}
                className="jv-hover flex h-9 w-full items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 text-left text-[12.5px] font-medium"
                style={{ color: textMain }}
              >
                <CornerDownLeft size={13} /> Open
              </button>
              {menuItem.kind === 'session' && menuItem.convId && onTogglePinSession && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onTogglePinSession(menuItem.convId!);
                    closeActionMenu();
                  }}
                  className="jv-hover flex h-9 w-full items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 text-left text-[12.5px] font-medium"
                  style={{ color: textMain }}
                >
                  {menuPinned ? <PinOff size={13} /> : <Pin size={13} />}
                  {menuPinned ? 'Unpin' : 'Pin'}
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleCopyTitle(menuItem)}
                className="jv-hover flex h-9 w-full items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 text-left text-[12.5px] font-medium"
                style={{ color: textMain }}
              >
                <Copy size={13} /> Copy title
              </button>
              {menuItem.kind === 'session' && menuItem.convId && onDeleteSession && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onDeleteSession(menuItem.convId!);
                    closeActionMenu();
                  }}
                  className="jv-hover flex h-9 w-full items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 text-left text-[12.5px] font-semibold"
                  style={{ color: 'var(--status-danger)' }}
                >
                  <Trash2 size={13} /> Delete
                </button>
              )}
            </div>
          </div>
        );
      })()}
    </div>,
    document.body,
  );
};
