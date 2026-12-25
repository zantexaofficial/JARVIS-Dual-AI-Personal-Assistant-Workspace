import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  autoUpdate,
  flip,
  FloatingFocusManager,
  FloatingPortal,
  offset,
  shift,
  size,
  useDismiss,
  useFloating,
  useInteractions,
  useRole,
  type Placement,
  type VirtualElement,
} from '@floating-ui/react';
import { X } from 'lucide-react';

/**
 * Global coordinator ensuring only one popup menu / bottom sheet is open at a time.
 */
interface MenuCoordinatorContextValue {
  activeMenuId: string | null;
  openMenu: (id: string) => void;
  closeMenu: (id?: string) => void;
  registerCloser: (id: string, closer: () => void) => () => void;
}

const MenuCoordinatorContext = createContext<MenuCoordinatorContextValue | null>(null);

export const MenuCoordinatorProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const closersRef = useRef<Map<string, () => void>>(new Map());

  const registerCloser = useCallback((id: string, closer: () => void) => {
    closersRef.current.set(id, closer);
    return () => {
      closersRef.current.delete(id);
    };
  }, []);

  const openMenu = useCallback((id: string) => {
    closersRef.current.forEach((closer, otherId) => {
      if (otherId !== id) closer();
    });
    setActiveMenuId(id);
  }, []);

  const closeMenu = useCallback((id?: string) => {
    setActiveMenuId((curr) => {
      if (!id || curr === id) return null;
      return curr;
    });
  }, []);

  const value = useMemo(
    () => ({ activeMenuId, openMenu, closeMenu, registerCloser }),
    [activeMenuId, openMenu, closeMenu, registerCloser],
  );

  return (
    <MenuCoordinatorContext.Provider value={value}>{children}</MenuCoordinatorContext.Provider>
  );
};

export function useMenuCoordinator(menuId: string, open: boolean, onClose: () => void) {
  const ctx = useContext(MenuCoordinatorContext);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!ctx) return;
    return ctx.registerCloser(menuId, () => onCloseRef.current());
  }, [ctx, menuId]);

  useEffect(() => {
    if (!ctx) return;
    if (open) {
      ctx.openMenu(menuId);
    } else {
      ctx.closeMenu(menuId);
    }
  }, [ctx, menuId, open]);
}

function useIsMobileSheetViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)').matches : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 639px)');
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);

  return isMobile;
}

export interface FloatingMenuItem {
  id: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  badge?: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  active?: boolean;
  checked?: boolean;
  role?: 'menuitem' | 'switch' | 'option';
  htmlFor?: string;
  dividerBefore?: boolean;
  onSelect?: () => void;
}

export interface FloatingMenuProps {
  menuId: string;
  open: boolean;
  onClose: () => void;
  anchorEl?: HTMLElement | null;
  virtualPoint?: { x: number; y: number } | null;
  placement?: Placement;
  width?: number;
  maxHeight?: number;
  ariaLabel: string;
  header?: React.ReactNode;
  sheetTitle?: string;
  sheetSubtitle?: string;
  testId?: string;
  /** Keep focus in the triggering control (e.g. composer textarea while typing `/`). */
  preserveExternalFocus?: boolean;
  /** Externally controlled active highlight index (for textarea-owned `/` list). */
  activeIndex?: number;
  onActiveIndexChange?: (index: number) => void;
  /** Explicit element to return focus to on close. Defaults to `anchorEl`. */
  returnFocusEl?: HTMLElement | null;
  /** Render custom inner body (still wrapped in Floating UI portal, sizing, flip/shift, or bottom sheet). */
  children?: React.ReactNode;
  /** Declarative list items for automatic ArrowUp/ArrowDown/Home/End/Enter navigation. */
  items?: FloatingMenuItem[];
  /** Custom footer inside bottom sheet (e.g. separate destructive Delete button). */
  sheetFooter?: React.ReactNode;
  /** Optional quick action row rendered above list inside mobile bottom sheet. */
  sheetQuickActions?: React.ReactNode;
}

export const FloatingMenu: React.FC<FloatingMenuProps> = ({
  menuId,
  open,
  onClose,
  anchorEl,
  virtualPoint,
  placement = 'bottom-end',
  width = 232,
  maxHeight = 420,
  ariaLabel,
  header,
  sheetTitle,
  sheetSubtitle,
  testId,
  preserveExternalFocus = false,
  activeIndex: controlledActiveIndex,
  onActiveIndexChange,
  returnFocusEl,
  children,
  items,
  sheetFooter,
  sheetQuickActions,
}) => {
  useMenuCoordinator(menuId, open, onClose);
  const isMobileSheet = useIsMobileSheetViewport();

  const [internalActiveIndex, setInternalActiveIndex] = useState<number>(-1);
  const [sheetDragY, setSheetDragY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);
  const sheetScrollRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const prevOpenRef = useRef(false);
  const storedReturnFocusRef = useRef<HTMLElement | null>(null);
  const closedBySelectionRef = useRef(false);

  const isControlledIndex = typeof controlledActiveIndex === 'number';
  const activeIndex = isControlledIndex ? controlledActiveIndex : internalActiveIndex;

  const setActiveIdx = useCallback(
    (idx: number) => {
      if (!isControlledIndex) setInternalActiveIndex(idx);
      onActiveIndexChange?.(idx);
    },
    [isControlledIndex, onActiveIndexChange],
  );

  // Capture focus origin on open and restore cleanly on close
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      closedBySelectionRef.current = false;
      setSheetDragY(0);
      storedReturnFocusRef.current =
        returnFocusEl ??
        anchorEl ??
        (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      if (!isControlledIndex) {
        setInternalActiveIndex(-1);
      }
    } else if (!open && prevOpenRef.current) {
      const target = returnFocusEl ?? storedReturnFocusRef.current;
      if (!preserveExternalFocus && target && typeof target.focus === 'function' && target.isConnected) {
        window.requestAnimationFrame(() => {
          target.focus({ preventScroll: true });
        });
      }
    }
    prevOpenRef.current = open;
  }, [open, anchorEl, returnFocusEl, preserveExternalFocus, isControlledIndex]);

  const virtualReference = useMemo<VirtualElement | null>(() => {
    if (!virtualPoint) return null;
    const { x, y } = virtualPoint;
    return {
      getBoundingClientRect: () => ({
        x,
        y,
        width: 0,
        height: 0,
        top: y,
        left: x,
        right: x,
        bottom: y,
        toJSON: () => ({}),
      }),
    };
  }, [virtualPoint]);

  const { refs, floatingStyles, context } = useFloating({
    open: open && !isMobileSheet,
    onOpenChange: (nextOpen) => {
      if (!nextOpen) onClose();
    },
    placement,
    strategy: 'fixed',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(8),
      flip({ padding: 10, crossAxis: true, fallbackAxisSideDirection: 'start' }),
      shift({ padding: 10 }),
      size({
        padding: 10,
        apply({ availableHeight, availableWidth, elements }) {
          const cappedH = Math.max(120, Math.min(maxHeight, availableHeight - 4));
          const cappedW = Math.min(width, Math.max(180, availableWidth - 8));
          Object.assign(elements.floating.style, {
            maxHeight: `${Math.round(cappedH)}px`,
            width: `${Math.round(cappedW)}px`,
            maxWidth: `${Math.round(Math.max(180, availableWidth - 8))}px`,
          });
        },
      }),
    ],
  });

  useLayoutEffect(() => {
    if (isMobileSheet) return;
    if (virtualReference) {
      refs.setReference(virtualReference);
    } else if (anchorEl) {
      refs.setReference(anchorEl);
    } else {
      refs.setReference(null);
    }
  }, [isMobileSheet, virtualReference, anchorEl, refs]);

  const dismiss = useDismiss(context, {
    enabled: open && !isMobileSheet,
    outsidePressEvent: 'pointerdown',
    escapeKey: true,
    outsidePress: (event) => {
      const target = event.target as Node | null;
      if (anchorEl && target && anchorEl.contains(target)) {
        return true;
      }
      return true;
    },
  });
  const role = useRole(context, { role: preserveExternalFocus ? 'listbox' : 'menu' });
  const { getFloatingProps } = useInteractions([dismiss, role]);

  // Escape handler for mobile bottom sheet (and preserveExternalFocus safety)
  useEffect(() => {
    if (!open || !isMobileSheet) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isMobileSheet, onClose]);

  // Keyboard navigation when menu owns focus
  const handleMenuKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!items || items.length === 0) return;
      const enabledIndices = items
        .map((item, idx) => (!item.disabled ? idx : -1))
        .filter((i) => i >= 0);
      if (enabledIndices.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const curPos = enabledIndices.indexOf(activeIndex);
        const nextIdx =
          curPos < 0 ? enabledIndices[0] : enabledIndices[(curPos + 1) % enabledIndices.length];
        setActiveIdx(nextIdx);
        itemRefs.current[nextIdx]?.focus({ preventScroll: false });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const curPos = enabledIndices.indexOf(activeIndex);
        const prevIdx =
          curPos < 0
            ? enabledIndices[enabledIndices.length - 1]
            : enabledIndices[(curPos - 1 + enabledIndices.length) % enabledIndices.length];
        setActiveIdx(prevIdx);
        itemRefs.current[prevIdx]?.focus({ preventScroll: false });
      } else if (e.key === 'Home') {
        e.preventDefault();
        const first = enabledIndices[0];
        setActiveIdx(first);
        itemRefs.current[first]?.focus({ preventScroll: false });
      } else if (e.key === 'End') {
        e.preventDefault();
        const last = enabledIndices[enabledIndices.length - 1];
        setActiveIdx(last);
        itemRefs.current[last]?.focus({ preventScroll: false });
      } else if (e.key === 'Enter' || e.key === ' ') {
        if (activeIndex >= 0 && items[activeIndex] && !items[activeIndex].disabled) {
          const picked = items[activeIndex];
          if (picked.htmlFor) {
            e.preventDefault();
            const labelEl = itemRefs.current[activeIndex];
            labelEl?.click();
            return;
          }
          e.preventDefault();
          picked.onSelect?.();
        }
      }
    },
    [items, activeIndex, setActiveIdx],
  );

  // Scroll highlighted item into view when controlled externally (e.g. slash skills)
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const el = itemRefs.current[activeIndex];
    el?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  if (!open || typeof document === 'undefined') return null;

  const renderDeclarativeItems = (isSheet: boolean) => {
    if (!items) return null;
    return items.map((item, idx) => {
      const highlighted = idx === activeIndex || Boolean(item.active);
      const isSwitch = item.role === 'switch';
      const itemClasses = `jv-focus flex w-full items-center gap-3 rounded-xl border-0 text-left transition-colors ${
        isSheet ? 'min-h-[44px] px-3 py-2.5' : 'min-h-[36px] px-2.5 py-2'
      } ${item.disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer jv-hover'}`;

      const itemStyle: React.CSSProperties = {
        backgroundColor: highlighted ? 'var(--bg-active-soft)' : 'transparent',
        color: item.danger ? 'var(--status-danger)' : 'var(--text-primary)',
      };

      const inner = (
        <>
          {item.icon && (
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors"
              style={{
                backgroundColor: item.danger
                  ? 'var(--status-danger-bg)'
                  : highlighted || item.checked
                    ? 'var(--bg-active-soft)'
                    : 'var(--bg-subtle)',
                color: item.danger
                  ? 'var(--status-danger)'
                  : highlighted || item.checked
                    ? 'var(--accent-strong)'
                    : 'var(--text-icon)',
              }}
            >
              {item.icon}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span
                className={`truncate font-semibold ${
                  isSheet ? 'text-[14px]' : 'text-[13px]'
                }`}
              >
                {item.label}
              </span>
              {item.badge && (
                <span
                  className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  {item.badge}
                </span>
              )}
            </span>
            {item.description && (
              <span
                className={`block truncate ${isSheet ? 'text-[12px]' : 'text-[11.5px]'}`}
                style={{ color: 'var(--text-faint)' }}
              >
                {item.description}
              </span>
            )}
          </span>
          {item.shortcut && (
            <span
              className="shrink-0 font-mono text-[11px]"
              style={{ color: 'var(--text-faint)' }}
            >
              {item.shortcut}
            </span>
          )}
          {isSwitch && (
            <span
              aria-hidden="true"
              className="flex h-[20px] w-[34px] shrink-0 items-center rounded-full p-0.5 transition-colors"
              style={{
                backgroundColor: item.checked ? 'var(--accent)' : 'var(--border-input)',
              }}
            >
              <span
                className="h-4 w-4 rounded-full bg-white shadow transition-transform"
                style={{ transform: item.checked ? 'translateX(14px)' : 'translateX(0)' }}
              />
            </span>
          )}
        </>
      );

      return (
        <React.Fragment key={item.id}>
          {item.dividerBefore && (
            <div className="my-1.5 h-px" style={{ backgroundColor: 'var(--border-soft)' }} />
          )}
          {item.htmlFor ? (
            <label
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              htmlFor={item.htmlFor}
              role={item.role || 'menuitem'}
              tabIndex={-1}
              onMouseEnter={() => setActiveIdx(idx)}
              onClick={() => {
                closedBySelectionRef.current = true;
                item.onSelect?.();
              }}
              className={itemClasses}
              style={itemStyle}
            >
              {inner}
            </label>
          ) : (
            <button
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              type="button"
              role={item.role || 'menuitem'}
              aria-checked={isSwitch ? Boolean(item.checked) : undefined}
              aria-selected={item.role === 'option' ? highlighted : undefined}
              disabled={item.disabled}
              tabIndex={preserveExternalFocus ? -1 : -1}
              onMouseEnter={() => setActiveIdx(idx)}
              onMouseDown={
                preserveExternalFocus
                  ? (e) => {
                      e.preventDefault();
                      if (!item.disabled) item.onSelect?.();
                    }
                  : undefined
              }
              onClick={(e) => {
                if (preserveExternalFocus) {
                  e.preventDefault();
                  return;
                }
                if (item.disabled) return;
                closedBySelectionRef.current = true;
                item.onSelect?.();
              }}
              className={itemClasses}
              style={itemStyle}
            >
              {inner}
            </button>
          )}
        </React.Fragment>
      );
    });
  };

  // Below 640px: responsive bottom sheet with drag-to-close, safe-area padding & 44px touch targets
  if (isMobileSheet) {
    const startDrag = (clientY: number) => {
      const scroller = sheetScrollRef.current;
      if (scroller && scroller.scrollTop > 2) return;
      dragStartYRef.current = clientY;
    };
    const moveDrag = (clientY: number) => {
      if (dragStartYRef.current === null) return;
      const dy = clientY - dragStartYRef.current;
      if (dy > 0) setSheetDragY(dy);
    };
    const endDrag = () => {
      if (sheetDragY > 68) {
        onClose();
      } else {
        setSheetDragY(0);
      }
      dragStartYRef.current = null;
    };

    return (
      <FloatingPortal>
        <div
          role={preserveExternalFocus ? 'listbox' : 'dialog'}
          aria-modal={preserveExternalFocus ? undefined : true}
          aria-label={ariaLabel}
          data-testid={testId}
          className="fixed inset-0 z-[140] flex items-end justify-center bg-black/38 px-2.5 pt-10 pb-[calc(10px+env(safe-area-inset-bottom))] backdrop-blur-[3px] transition-opacity"
          onClick={onClose}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleMenuKeyDown}
            onTouchStart={(e) => {
              const t = e.touches[0];
              if (t) startDrag(t.clientY);
            }}
            onTouchMove={(e) => {
              const t = e.touches[0];
              if (t) moveDrag(t.clientY);
            }}
            onTouchEnd={endDrag}
            onTouchCancel={endDrag}
            className="liquid-island-glass liquid-sheet-in relative flex max-h-[82dvh] w-full max-w-[480px] flex-col overflow-hidden rounded-[28px] px-3.5 pt-2 pb-3.5"
            style={{
              color: 'var(--text-primary)',
              transform: sheetDragY > 0 ? `translate3d(0, ${sheetDragY}px, 0)` : undefined,
              transition:
                sheetDragY === 0 ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
            }}
          >
            {/* Drag Handle */}
            <div
              onPointerDown={(e) => startDrag(e.clientY)}
              onPointerMove={(e) => {
                if (e.buttons === 1) moveDrag(e.clientY);
              }}
              onPointerUp={endDrag}
              className="mx-auto mb-2.5 flex w-full cursor-grab justify-center py-1"
            >
              <span className="h-1 w-10 rounded-full bg-current opacity-25" />
            </div>

            {(sheetTitle || header) && (
              <div className="mb-2.5 flex items-start justify-between gap-3 px-1">
                <div className="min-w-0 flex-1">
                  {header ?? (
                    <>
                      <h3 className="truncate text-[15.5px] font-semibold tracking-[-0.01em]">
                        {sheetTitle}
                      </h3>
                      {sheetSubtitle && (
                        <p
                          className="mt-0.5 truncate text-[12px] font-medium"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {sheetSubtitle}
                        </p>
                      )}
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={`Close ${ariaLabel}`}
                  className="jv-press jv-focus flex h-11 w-11 -mr-1.5 -mt-1.5 shrink-0 items-center justify-center rounded-full border-0 bg-transparent"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span
                    className="flex h-8 w-8 items-center justify-center rounded-full"
                    style={{ backgroundColor: 'var(--bg-subtle)' }}
                  >
                    <X size={15} />
                  </span>
                </button>
              </div>
            )}

            <div
              ref={sheetScrollRef}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5"
            >
              {sheetQuickActions && <div className="mb-2.5">{sheetQuickActions}</div>}
              {children ?? <div className="flex flex-col gap-0.5">{renderDeclarativeItems(true)}</div>}
            </div>

            {sheetFooter && <div className="mt-2.5 shrink-0">{sheetFooter}</div>}
          </div>
        </div>
      </FloatingPortal>
    );
  }

  // >= 640px: Floating UI positioned popover menu with auto flip, shift, size & internal scroll
  const floatingContent = (
    <div
      ref={refs.setFloating}
      style={{
        ...floatingStyles,
        backgroundColor: 'var(--bg-card-solid)',
        borderColor: 'var(--border-card)',
        boxShadow: 'var(--shadow-menu)',
        color: 'var(--text-primary)',
      }}
      data-testid={testId}
      aria-label={ariaLabel}
      className="jv-menu-pop z-[140] flex flex-col overflow-hidden rounded-2xl border p-1.5"
      onKeyDown={handleMenuKeyDown}
      {...getFloatingProps()}
    >
      {header && <div className="shrink-0">{header}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {children ?? renderDeclarativeItems(false)}
      </div>
      {sheetFooter && <div className="mt-1 shrink-0">{sheetFooter}</div>}
    </div>
  );

  return (
    <FloatingPortal>
      {preserveExternalFocus ? (
        floatingContent
      ) : (
        <FloatingFocusManager
          context={context}
          modal={false}
          returnFocus={false}
          initialFocus={-1}
        >
          {floatingContent}
        </FloatingFocusManager>
      )}
    </FloatingPortal>
  );
};
