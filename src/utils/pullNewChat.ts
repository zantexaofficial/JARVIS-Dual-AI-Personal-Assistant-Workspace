export const PULL_NEW_CHAT_THRESHOLD_PX = 76;
export const PULL_NEW_CHAT_MAX_VISUAL_PX = 104;

export interface PullNewChatState {
  visualOffset: number;
  progress: number;
  armed: boolean;
}

/**
 * Checks whether a scrollable chat container is positioned at (or very near) the bottom.
 */
export function isScrollAtBottom(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  tolerancePx = 10,
): boolean {
  if (!Number.isFinite(scrollTop) || !Number.isFinite(clientHeight) || !Number.isFinite(scrollHeight)) {
    return true;
  }
  if (scrollHeight <= clientHeight + tolerancePx) return true;
  return scrollHeight - (scrollTop + clientHeight) <= tolerancePx;
}

/**
 * Restricts the slide-up-to-new-chat gesture to mobile viewports (<768px)
 * so laptop/desktop wheel and trackpad scrolling stay strictly in-chat.
 */
export function isMobilePullNewChatEnabled(viewportWidth: number): boolean {
  return Number.isFinite(viewportWidth) && viewportWidth > 0 && viewportWidth < 768;
}

/**
 * Converts raw upward pull pixels (finger drag on mobile) into
 * rubber-banded visual offset, circular progress [0..1], and armed threshold state.
 */
export function computePullNewChatState(rawPullPx: number): PullNewChatState {
  if (!Number.isFinite(rawPullPx) || rawPullPx <= 0) {
    return { visualOffset: 0, progress: 0, armed: false };
  }
  const rubber = Math.pow(rawPullPx, 0.82) * 1.65;
  const visualOffset = Math.min(PULL_NEW_CHAT_MAX_VISUAL_PX, Math.round(rubber * 10) / 10);
  const progress = Math.min(1, Math.max(0, rawPullPx / PULL_NEW_CHAT_THRESHOLD_PX));
  return {
    visualOffset,
    progress,
    armed: rawPullPx >= PULL_NEW_CHAT_THRESHOLD_PX,
  };
}
