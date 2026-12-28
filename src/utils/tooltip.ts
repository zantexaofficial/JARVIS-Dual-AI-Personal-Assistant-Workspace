/**
 * Pure hover-tooltip eligibility helpers so tooltips only display on devices
 * with a fine pointer (mouse/trackpad) and never linger after touch interactions.
 */

export function hasDesktopFinePointer(win?: unknown): boolean {
  const target =
    win !== undefined
      ? win
      : typeof window !== 'undefined'
        ? window
        : undefined;
  if (!target || typeof target !== 'object') return false;
  const winWidth = (target as { innerWidth?: unknown }).innerWidth;
  if (typeof winWidth === 'number' && winWidth < 640) return false;
  const matchMediaFn = (target as { matchMedia?: (q: string) => { matches: boolean } }).matchMedia;
  if (typeof matchMediaFn !== 'function') return false;
  try {
    return Boolean(matchMediaFn.call(target, '(hover: hover) and (pointer: fine)').matches);
  } catch {
    return false;
  }
}

export function canShowHoverTooltip(options: {
  hasContent: boolean;
  finePointer: boolean;
  recentTouch: boolean;
  pointerType?: string;
}): boolean {
  if (!options.hasContent) return false;
  if (!options.finePointer) return false;
  if (options.recentTouch) return false;
  if (options.pointerType === 'touch') return false;
  return true;
}
