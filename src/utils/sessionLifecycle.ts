export const STALE_RESUME_MS = 10 * 60 * 1000;
export const SESSION_CONV_STORAGE_KEY = 'jv_session_active_conv';
export const SESSION_BOOTED_KEY = 'jv_session_booted';
export const LAST_HIDDEN_AT_KEY = 'jv_last_hidden_at';

/**
 * Returns true if the app was closed/backgrounded long enough that reopening
 * should start cleanly on a fresh New Chat (like ChatGPT / Claude).
 */
export function shouldStartFreshChatOnResume(
  lastHiddenAtMs: number | null | undefined,
  nowMs: number,
  thresholdMs: number = STALE_RESUME_MS,
): boolean {
  if (typeof lastHiddenAtMs !== 'number' || !Number.isFinite(lastHiddenAtMs) || lastHiddenAtMs <= 0) {
    return false;
  }
  return nowMs - lastHiddenAtMs >= thresholdMs;
}

/**
 * Decides which conversation ID to show on initial boot.
 * Returns '' (empty string) to open a clean New Chat screen without creating
 * empty placeholder records in history or Firestore.
 */
export function resolveInitialConversationId(options: {
  sessionConvId: string | null | undefined;
  conversations: ReadonlyArray<{ id: string }>;
  isFreshAppOpen: boolean;
  isStaleResume?: boolean;
}): string {
  if (options.isFreshAppOpen || options.isStaleResume) return '';
  const candidate = (options.sessionConvId || '').trim();
  if (!candidate) return '';
  return options.conversations.some((c) => c.id === candidate) ? candidate : '';
}

/**
 * Inspects browser navigation entry type safely (works in browsers & SSR).
 */
export function detectFreshAppOpen(
  sessionHasBootFlag: boolean,
  navigationType: string | undefined,
): boolean {
  if (!sessionHasBootFlag) return true;
  if (navigationType === 'navigate') return true;
  return false;
}
