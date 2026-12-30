import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  ArrowLeft,
  Check,
  MessageSquare,
  PanelRight,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { auth } from './firebase.ts';
import {
  completeUserOnboarding,
  deleteConversationDoc,
  deleteConversationDocsBatch,
  deleteMemoryDocsBatch,
  deleteProjectDocsBatch,
  ensureUserProfileDoc,
  loadUserWorkspace,
  subscribeToUserConversations,
  subscribeToUserMemories,
  subscribeToUserProjects,
  syncUserPreferences,
  updateUserProfilePhoto,
  upsertConversationDoc,
  upsertMemoryDoc,
  upsertProjectDoc,
} from './services/firestoreService.ts';
import { Tooltip } from './components/Tooltip.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { AppUpdatePrompt } from './components/AppUpdatePrompt.tsx';
import { apiUrl } from './utils/appRelease.ts';
import { signOutNativeGoogle } from './utils/nativeGoogleAuth.ts';
import { resolvePwaThemeColor } from './utils/usePWAInstall.ts';
import {
  LiquidNotificationCenter,
  type LiquidToastNotice,
} from './components/LiquidNotificationCenter.tsx';
import {
  detectFreshAppOpen,
  LAST_HIDDEN_AT_KEY,
  resolveInitialConversationId,
  SESSION_BOOTED_KEY,
  SESSION_CONV_STORAGE_KEY,
  shouldStartFreshChatOnResume,
} from './utils/sessionLifecycle.ts';
import { AuthView } from './components/AuthView.tsx';
import { OnboardingView } from './components/OnboardingView.tsx';
import type {
  AiActivityEvent,
  AppSettings,
  AssistantId,
  ChatAttachment,
  Conversation,
  MemoryItem,
  MemoryOperation,
  Project,
  ProjectKind,
  ProjectStatus,
  ScreenId,
  TaskRepeat,
  UserProfile,
} from './types.ts';
import { INITIAL_STATE } from './data/seedData.ts';
import {
  computeNextRepeatDueAt,
  formatReminderLabel,
  formatRepeatBadge,
  installAudioUnlockListeners,
  isExplicitReminderIntent,
  parseNaturalReminderTime,
  parseReminderRepeat,
  playAppSound,
  showBrowserNotification,
  stopAppSound,
  syncPendingRemindersToPushServer,
} from './utils/sounds.ts';
import {
  buildExportSnapshot,
  clearCachedWorkspaceSnapshot,
  clearPendingDeletedConvIds,
  clearPersistedState,
  loadCachedWorkspaceSnapshot,
  loadPendingDeletedConvIds,
  loadThemePreference,
  parseImportSnapshot,
  saveCachedWorkspaceSnapshot,
  savePendingDeletedConvIds,
  saveThemePreference,
  type PersistedState,
} from './utils/storage.ts';
import { DEFAULT_SETTINGS, resolveEffectiveTheme } from './utils/settings.ts';
import {
  addMemoryItem,
  applyMemoryOperations,
  deriveConversationTitle,
  detectForgetIntent,
  extractMemoryCandidateFromMessage,
  findMemoriesToForget,
  parseMemoryScopeHint,
  type AddMemoryOptions,
} from './utils/memory.ts';
import {
  deriveTurnSkills,
  mergeExtractedMemories,
  mergeExtractedTasks,
} from './utils/workspaceIntelligence.ts';
import {
  computeEntitySyncSignature,
  reconcileWorkspaceSnapshots,
} from './utils/workspaceSync.ts';
import {
  buildCompactHistoryContent,
  buildModelPromptWithAttachments,
} from './utils/fileTypes.ts';
import { deleteNodeFromProject, upsertFileInProject, createFolderNode } from './utils/projects.ts';
import {
  ASSISTANT_PROFILES,
  formatAssistantLabel,
  getVoiceForAssistant,
  resolveAllowedAssistant,
  resolveAssistantDisplayName,
} from './utils/assistant.ts';
import {
  getInitialSidebarState,
  replaceUserMessageAndTruncate,
  resolveHorizontalSwipeAction,
  sortConversationsByUpdatedAt,
  type DrawerDragTargets,
} from './utils/navigation.ts';
import {
  ensureNativeNotificationSetup,
  subscribeNativeNotificationActions,
  syncNativeTaskAlarms,
} from './utils/nativeNotifications.ts';
import { isCapacitorNative } from './utils/appRelease.ts';
import {
  generateSmartChatTitle,
  removeFailedAssistantTurn,
  resolveRetryTarget,
  type FailedRequestSnapshot,
} from './utils/chatRetry.ts';
import { cleanErrorMessage } from './firebase.ts';
import { PrimarySidebar } from './components/PrimarySidebar.tsx';
import { HomeView } from './components/HomeView.tsx';
import { ProjectsHubView } from './components/ProjectsHubView.tsx';
import { IdeView } from './components/IdeView.tsx';
import { LiveVoiceView } from './components/LiveVoiceView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { BrandView } from './components/BrandView.tsx';
import { MemoryView } from './components/MemoryView.tsx';
import { WorkspaceSkeleton } from './components/WorkspaceSkeleton.tsx';
import { CommandSearchModal } from './components/CommandSearchModal.tsx';
import { InlineSearchSheet } from './components/InlineSearchSheet.tsx';
import {
  getRecentSearchStorageKey,
  parseRecentSearches,
  pushRecentSearch,
  removeRecentSearch,
} from './utils/recentSearches.ts';

const SnowflakeToggleIcon: React.FC<{ active: boolean; size?: number }> = ({
  active,
  size = 17,
}) => {
  const arm = (
    <>
      <line x1="12" y1="2.75" x2="12" y2="21.25" />
      <path d="M9.65 5.15 12 7.5l2.35-2.35" />
      <path d="M9.65 18.85 12 16.5l2.35 2.35" />
    </>
  );
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {!active && (
        <defs>
          <mask id="jv-snow-slash-mask">
            <rect x="0" y="0" width="24" height="24" fill="white" />
            <line
              x1="3.4"
              y1="3.4"
              x2="20.6"
              y2="20.6"
              stroke="black"
              strokeWidth="4.2"
              strokeLinecap="round"
            />
          </mask>
        </defs>
      )}
      <g mask={!active ? 'url(#jv-snow-slash-mask)' : undefined}>
        <g>{arm}</g>
        <g transform="rotate(60 12 12)">{arm}</g>
        <g transform="rotate(120 12 12)">{arm}</g>
      </g>
      {!active && <line x1="3.6" y1="3.6" x2="20.4" y2="20.4" />}
    </svg>
  );
};

function createEmptyConversation(): Conversation {
  const now = new Date().toISOString();
  return {
    id: `conv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: 'New conversation',
    pinned: false,
    archived: false,
    createdAt: now,
    updatedAt: now,
    messages: [],
    tasks: [],
  };
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [syncNonce, setSyncNonce] = useState(0);
  const [, setAuthRefreshTick] = useState(0);
  const isEmailVerified = Boolean(
    firebaseUser &&
      (firebaseUser.emailVerified ||
        (auth.currentUser?.uid === firebaseUser.uid && auth.currentUser?.emailVerified)),
  );

  const [store, setStore] = useState<PersistedState>(() => {
    const savedTheme = loadThemePreference();
    if (!savedTheme) return INITIAL_STATE;
    return {
      ...INITIAL_STATE,
      settings: {
        ...INITIAL_STATE.settings,
        appearance: {
          ...INITIAL_STATE.settings.appearance,
          theme: savedTheme,
        },
      },
    };
  });
  const [screen, setScreen] = useState<ScreenId>('home');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeConversationIdState, setActiveConversationIdRaw] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      const navEntry = window.performance?.getEntriesByType?.('navigation')?.[0] as
        | PerformanceNavigationTiming
        | undefined;
      const hadBootFlag = window.sessionStorage.getItem(SESSION_BOOTED_KEY) === '1';
      const isFresh = detectFreshAppOpen(hadBootFlag, navEntry?.type);
      const lastHiddenRaw = window.localStorage.getItem(LAST_HIDDEN_AT_KEY);
      const lastHiddenAt = lastHiddenRaw ? Number(lastHiddenRaw) : null;
      const isStale = shouldStartFreshChatOnResume(lastHiddenAt, Date.now());
      window.sessionStorage.setItem(SESSION_BOOTED_KEY, '1');
      if (isFresh || isStale) {
        window.sessionStorage.removeItem(SESSION_CONV_STORAGE_KEY);
        return '';
      }
      return window.sessionStorage.getItem(SESSION_CONV_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const setActiveConversationId = useCallback((id: string) => {
    setActiveConversationIdRaw(id);
    if (typeof window !== 'undefined') {
      try {
        if (id) {
          window.sessionStorage.setItem(SESSION_CONV_STORAGE_KEY, id);
        } else {
          window.sessionStorage.removeItem(SESSION_CONV_STORAGE_KEY);
        }
      } catch {}
    }
  }, []);

  const activeConversationId = activeConversationIdState;
  const [liquidToast, setLiquidToast] = useState<LiquidToastNotice | null>(null);
  const liquidToastTimerRef = useRef<number | null>(null);
  const showLiquidToast = useCallback(
    (notice: Omit<LiquidToastNotice, 'id'>, durationMs = 2600) => {
      if (liquidToastTimerRef.current !== null) {
        window.clearTimeout(liquidToastTimerRef.current);
      }
      const next: LiquidToastNotice = {
        ...notice,
        id: `toast_${Date.now().toString(36)}`,
      };
      setLiquidToast(next);
      liquidToastTimerRef.current = window.setTimeout(() => {
        setLiquidToast((cur) => (cur?.id === next.id ? null : cur));
      }, durationMs);
    },
    [],
  );
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [leftOpen, setLeftOpen] = useState(() =>
    typeof window !== 'undefined' ? getInitialSidebarState(window.innerWidth).leftOpen : true,
  );
  const [rightOpen, setRightOpen] = useState(() =>
    typeof window !== 'undefined' ? getInitialSidebarState(window.innerWidth).rightOpen : false,
  );
  const [isStreaming, setIsStreaming] = useState(false);
  const [analyzingWorkspace, setAnalyzingWorkspace] = useState(false);
  const [composerInputActive, setComposerInputActive] = useState(false);
  const [virtualKeyboardOpen, setVirtualKeyboardOpen] = useState(false);
  const [liveTranscriptOpen, setLiveTranscriptOpen] = useState(false);
  const [inChatLiveActive, setInChatLiveActive] = useState(false);
  const [liveDockPortalEl, setLiveDockPortalEl] = useState<HTMLDivElement | null>(null);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [inlineSearchOpen, setInlineSearchOpen] = useState(false);
  const [inlineSearchQuery, setInlineSearchQuery] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const inlineSearchInputRef = useRef<HTMLInputElement>(null);
  const [quickSearchQuery, setQuickSearchQuery] = useState('');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [systemPrefersDark, setSystemPrefersDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false,
  );

  const abortRef = useRef<AbortController | null>(null);
  const storeRef = useRef(store);
  storeRef.current = store;
  const swipeStartRef = useRef<{
    x: number;
    y: number;
    ignore: boolean;
    dragMode: 'open-left' | 'open-right' | null;
    lastDx: number;
  } | null>(null);
  const leftDrawerTargetsRef = useRef<DrawerDragTargets>({ aside: null, backdrop: null });
  const rightDrawerTargetsRef = useRef<DrawerDragTargets>({ aside: null, backdrop: null });
  const liveDrawerTargetsRef = useRef<DrawerDragTargets>({ aside: null, backdrop: null });
  const lastFailedRequestRef = useRef<FailedRequestSnapshot | null>(null);
  const [activeReminder, setActiveReminder] = useState<{
    convId: string;
    taskId: string;
    text: string;
    dueAt: string;
    repeat?: TaskRepeat;
  } | null>(null);

  const remoteMemoryIdsRef = useRef<Set<string>>(new Set());
  const remoteConvIdsRef = useRef<Set<string>>(new Set());
  const pendingDeletedConvIdsRef = useRef<Set<string>>(new Set());
  const remoteProjectIdsRef = useRef<Set<string>>(new Set());
  const syncEnabledRef = useRef(false);
  const prevSyncSnapshotRef = useRef<PersistedState | null>(null);
  const syncInFlightRef = useRef(false);
  const syncPendingRef = useRef(false);
  const lastSyncedPrefsSigRef = useRef<string>('');
  const lastSyncedMemSigRef = useRef<Map<string, string>>(new Map());
  const lastSyncedConvSigRef = useRef<Map<string, string>>(new Map());
  const lastSyncedProjSigRef = useRef<Map<string, string>>(new Map());
  const userProfileRef = useRef<UserProfile | null>(null);
  useEffect(() => {
    userProfileRef.current = userProfile;
  }, [userProfile]);
  const firebaseUserRef = useRef<User | null>(null);
  useEffect(() => {
    firebaseUserRef.current = firebaseUser;
  }, [firebaseUser]);
  const isStreamingRef = useRef(false);
  const streamingConvIdRef = useRef<string>('');
  const streamRunIdRef = useRef<number>(0);
  useEffect(() => {
    isStreamingRef.current = isStreaming;
  }, [isStreaming]);

  const [, setReminderClockTick] = useState(0);
  const reminderVoiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const reminderVoiceTimerRef = useRef<number | null>(null);

  // Unlock HTML5/WebAudio playback on first user pointer/touch gesture (needed on Android/iOS WebViews)
  useEffect(() => installAudioUnlockListeners(), []);

  const triggerTaskAlarmFeedback = useCallback(
    (hit: { convId: string; taskId: string; text: string; dueAt: string; repeat?: TaskRepeat }) => {
      const snapshot = storeRef.current;
      setActiveReminder(hit);

      if (snapshot.settings.general.soundEffectsEnabled !== false) {
        playAppSound('task_reminder', {
          enabled: true,
          volume: snapshot.settings.general.soundVolume ?? 0.85,
          loop: true,
        });
      }

      if (snapshot.settings.voice.voiceOutputEnabled) {
        if (reminderVoiceTimerRef.current) window.clearTimeout(reminderVoiceTimerRef.current);
        reminderVoiceTimerRef.current = window.setTimeout(() => {
          const activeId = resolveAllowedAssistant(
            storeRef.current.activeAssistant,
            storeRef.current.settings.ai.assistantAccess,
          );
          const voice = getVoiceForAssistant(activeId, storeRef.current.settings);
          const speakFallbackBrowser = () => {
            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
              try {
                window.speechSynthesis.cancel();
                const utter = new SpeechSynthesisUtterance(`Reminder: ${hit.text}`);
                utter.volume = storeRef.current.settings.voice.volume;
                utter.rate = storeRef.current.settings.voice.speechSpeed;
                window.speechSynthesis.speak(utter);
              } catch {
                // Ignore SpeechSynthesis errors
              }
            }
          };

          fetch(apiUrl('/api/tts'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: `Reminder: ${hit.text}`,
              assistantId: activeId,
              voice,
            }),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((data: { audioBase64?: string | null; fallback?: string } | null) => {
              if (data?.audioBase64) {
                stopAppSound('task_reminder');
                if (reminderVoiceAudioRef.current) {
                  reminderVoiceAudioRef.current.pause();
                }
                const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
                audio.volume = storeRef.current.settings.voice.volume;
                audio.playbackRate = storeRef.current.settings.voice.speechSpeed;
                reminderVoiceAudioRef.current = audio;
                audio.play().catch(speakFallbackBrowser);
              } else if (data?.fallback === 'browser') {
                stopAppSound('task_reminder');
                speakFallbackBrowser();
              }
            })
            .catch(() => {
              // Fall back to device speech if cloud TTS is unreachable
              speakFallbackBrowser();
            });
        }, 1600);
      }
    },
    [],
  );

  // Auto task reminder scheduler: checks every 4s + on tab focus, rings, shows popup/notification & optionally speaks aloud
  useEffect(() => {
    const checkReminders = () => {
      const nowMs = Date.now();
      const snapshot = storeRef.current;
      let triggered: {
        convId: string;
        taskId: string;
        text: string;
        dueAt: string;
        repeat?: TaskRepeat;
      } | null = null;

      for (const conv of snapshot.conversations) {
        if (conv.archived) continue;
        for (const task of conv.tasks) {
          if (task.done || task.reminded) continue;
          const targetIso = task.snoozedUntil || task.dueAt;
          if (!targetIso) continue;
          const dueMs = new Date(targetIso).getTime();
          if (!Number.isNaN(dueMs) && dueMs <= nowMs) {
            triggered = {
              convId: conv.id,
              taskId: task.id,
              text: task.text,
              dueAt: targetIso,
              repeat: task.repeat,
            };
            break;
          }
        }
        if (triggered) break;
      }

      if (!triggered) return;
      const hit = triggered;
      setStore((prev) => ({
        ...prev,
        conversations: prev.conversations.map((c) =>
          c.id === hit.convId
            ? {
                ...c,
                tasks: c.tasks.map((t) =>
                  t.id === hit.taskId ? { ...t, reminded: true } : t,
                ),
                updatedAt: new Date().toISOString(),
              }
            : c,
        ),
      }));

      triggerTaskAlarmFeedback(hit);

      if (snapshot.settings.general.notifications !== false) {
        const repeatTag = formatRepeatBadge(hit.repeat);
        void showBrowserNotification(
          repeatTag ? `${repeatTag} Reminder` : 'Task Reminder',
          hit.text,
          { convId: hit.convId, taskId: hit.taskId, repeat: hit.repeat },
        );
      }
    };

    checkReminders();
    const interval = window.setInterval(checkReminders, 4_000);
    const labelTick = window.setInterval(() => {
      const hasOpenTimedTask = storeRef.current.conversations.some(
        (c) => !c.archived && c.tasks.some((t) => !t.done && Boolean(t.snoozedUntil || t.dueAt)),
      );
      if (hasOpenTimedTask) {
        setReminderClockTick(Date.now());
      }
    }, 30_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkReminders();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(interval);
      window.clearInterval(labelTick);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (reminderVoiceTimerRef.current) window.clearTimeout(reminderVoiceTimerRef.current);
    };
  }, [triggerTaskAlarmFeedback]);

  // Helper to complete a one-time task or advance a repeating (daily/weekdays/weekly) reminder to its next slot
  const applyTaskCompleteOrAdvance = useCallback((convId: string, taskId: string) => {
    stopAppSound('task_reminder');
    reminderVoiceAudioRef.current?.pause();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    setStore((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === convId
          ? {
              ...c,
              tasks: c.tasks.map((t) => {
                if (t.id !== taskId) return t;
                if (t.repeat && t.repeat !== 'none') {
                  const nextDue = computeNextRepeatDueAt(t.snoozedUntil || t.dueAt, t.repeat, nowMs);
                  if (nextDue) {
                    return { ...t, dueAt: nextDue, snoozedUntil: undefined, reminded: false, done: false };
                  }
                }
                return { ...t, done: true, reminded: true };
              }),
              updatedAt: nowIso,
            }
          : c,
      ),
    }));
    setActiveReminder((prev) => (prev?.convId === convId && prev.taskId === taskId ? null : prev));
    if (storeRef.current.settings.general.soundEffectsEnabled !== false) {
      playAppSound('task_done', {
        enabled: true,
        volume: storeRef.current.settings.general.soundVolume ?? 0.85,
      });
    }
  }, []);

  const applyTaskSnooze5m = useCallback((convId: string, taskId: string) => {
    stopAppSound('task_reminder');
    reminderVoiceAudioRef.current?.pause();
    const snoozedUntil = new Date(Date.now() + 5 * 60_000).toISOString();
    setStore((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === convId
          ? {
              ...c,
              tasks: c.tasks.map((t) =>
                t.id === taskId ? { ...t, snoozedUntil, reminded: false } : t,
              ),
              updatedAt: new Date().toISOString(),
            }
          : c,
      ),
    }));
    setActiveReminder((prev) => (prev?.convId === convId && prev.taskId === taskId ? null : prev));
  }, []);

  // Listen for interactive Done / +5m actions triggered from Service Worker background notifications
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        action?: string;
        convId?: string;
        taskId?: string;
      } | null;
      if (!data || data.type !== 'REMINDER_ACTION' || !data.convId || !data.taskId) return;
      if (data.action === 'complete') {
        applyTaskCompleteOrAdvance(data.convId, data.taskId);
      } else if (data.action === 'snooze') {
        applyTaskSnooze5m(data.convId, data.taskId);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, [applyTaskCompleteOrAdvance, applyTaskSnooze5m]);

  // Auto sync pending reminders to background Web Push server for closed tabs / lock-screen delivery
  const lastSyncedRemindersSigRef = useRef<string>('');
  useEffect(() => {
    const pending: Array<{
      taskId: string;
      convId: string;
      text: string;
      dueAt: string;
      repeat?: string;
    }> = [];
    for (const conv of store.conversations) {
      if (conv.archived) continue;
      for (const t of conv.tasks) {
        if (!t.done && !t.reminded && (t.snoozedUntil || t.dueAt)) {
          pending.push({
            taskId: t.id,
            convId: conv.id,
            text: t.text,
            dueAt: t.snoozedUntil || t.dueAt!,
            repeat: t.repeat,
          });
        }
      }
    }
    const sig = JSON.stringify(pending);
    if (sig === lastSyncedRemindersSigRef.current) return;
    lastSyncedRemindersSigRef.current = sig;
    void syncPendingRemindersToPushServer(pending);
  }, [store.conversations]);

  // Native Android APK background task alarms & notification Done/+5m/Received/Tap actions
  useEffect(() => {
    if (!isCapacitorNative()) return;
    void ensureNativeNotificationSetup(false);
    return subscribeNativeNotificationActions(
      ({ action, convId, taskId, body }) => {
        if (action === 'complete') {
          applyTaskCompleteOrAdvance(convId, taskId);
        } else if (action === 'snooze') {
          applyTaskSnooze5m(convId, taskId);
        } else if (action === 'tap') {
          const targetTask = storeRef.current.conversations
            .find((c) => c.id === convId)
            ?.tasks.find((t) => t.id === taskId);
          if (targetTask && !targetTask.done) {
            setActiveConversationId(convId);
            setScreen('home');
            triggerTaskAlarmFeedback({
              convId,
              taskId,
              text: targetTask.text || body || 'Scheduled task reminder',
              dueAt: targetTask.snoozedUntil || targetTask.dueAt || new Date().toISOString(),
              repeat: targetTask.repeat,
            });
          }
        }
      },
      undefined,
      ({ convId, taskId, body, isTest }) => {
        if (isTest) {
          if (storeRef.current.settings.general.soundEffectsEnabled !== false) {
            playAppSound('task_reminder', {
              enabled: true,
              volume: storeRef.current.settings.general.soundVolume ?? 0.85,
              loop: false,
            });
          }
          return;
        }
        const targetTask = storeRef.current.conversations
          .find((c) => c.id === convId)
          ?.tasks.find((t) => t.id === taskId);
        if (targetTask && !targetTask.done) {
          triggerTaskAlarmFeedback({
            convId,
            taskId,
            text: targetTask.text || body || 'Scheduled task reminder',
            dueAt: targetTask.snoozedUntil || targetTask.dueAt || new Date().toISOString(),
            repeat: targetTask.repeat,
          });
        }
      },
    );
  }, [applyTaskCompleteOrAdvance, applyTaskSnooze5m, setActiveConversationId, triggerTaskAlarmFeedback]);

  useEffect(() => {
    if (!isCapacitorNative() || !authReady || workspaceLoading || !firebaseUser || !isEmailVerified) {
      return;
    }
    const timer = window.setTimeout(() => {
      void syncNativeTaskAlarms(
        store.conversations,
        store.settings.general.notifications !== false,
      );
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    store.conversations,
    store.settings.general.notifications,
    authReady,
    workspaceLoading,
    firebaseUser,
    isEmailVerified,
  ]);

  // Handle ?reminderAction=... query params when the app opens from a background notification button
  useEffect(() => {
    if (typeof window === 'undefined' || !authReady || workspaceLoading) return;
    const params = new URLSearchParams(window.location.search);
    const action = params.get('reminderAction');
    const convId = params.get('convId');
    const taskId = params.get('taskId');
    if (!action || !convId || !taskId) return;
    if (action === 'complete') applyTaskCompleteOrAdvance(convId, taskId);
    else if (action === 'snooze') applyTaskSnooze5m(convId, taskId);
    params.delete('reminderAction');
    params.delete('convId');
    params.delete('taskId');
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', nextUrl);
  }, [authReady, workspaceLoading, applyTaskCompleteOrAdvance, applyTaskSnooze5m]);

  // Firebase Auth Gate & Cloud Workspace Hydration (with instant UID-scoped cache boot)
  useEffect(() => {
    let cancelled = false;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      syncEnabledRef.current = false;
      if (!user) {
        if (cancelled) return;
        const savedTheme = loadThemePreference();
        setFirebaseUser(null);
        setUserProfile(null);
        setStore(
          savedTheme
            ? {
                ...INITIAL_STATE,
                settings: {
                  ...INITIAL_STATE.settings,
                  appearance: { ...INITIAL_STATE.settings.appearance, theme: savedTheme },
                },
              }
            : INITIAL_STATE,
        );
        setActiveConversationId('');
        setActiveProjectId('');
        remoteMemoryIdsRef.current = new Set();
        remoteConvIdsRef.current = new Set();
        pendingDeletedConvIdsRef.current = new Set();
        remoteProjectIdsRef.current = new Set();
        lastSyncedPrefsSigRef.current = '';
        lastSyncedMemSigRef.current = new Map();
        lastSyncedConvSigRef.current = new Map();
        lastSyncedProjSigRef.current = new Map();
        prevSyncSnapshotRef.current = null;
        clearPersistedState();
        clearCachedWorkspaceSnapshot();
        clearPendingDeletedConvIds();
        setWorkspaceLoading(false);
        setAuthReady(true);
        return;
      }

      setFirebaseUser(user);

      const sessionConvId =
        typeof window !== 'undefined'
          ? window.sessionStorage.getItem(SESSION_CONV_STORAGE_KEY)
          : null;

      const pendingDeleted = loadPendingDeletedConvIds(user.uid);
      pendingDeletedConvIdsRef.current = pendingDeleted;

      // Instant optimistic boot from UID-scoped cache if onboarding already completed
      const cached = loadCachedWorkspaceSnapshot(user.uid);
      const hasWarmCache = Boolean(cached && cached.profile.onboardingCompleted);
      if (hasWarmCache && cached) {
        const cachedHydrated: PersistedState = {
          ...cached.state,
          conversations: cached.state.conversations.filter((c) => !pendingDeleted.has(c.id)),
          activeAssistant: cached.state.activeAssistant || cached.profile.activeAssistant || 'jarvis',
        };
        const resolvedConvId = resolveInitialConversationId({
          sessionConvId,
          conversations: cachedHydrated.conversations,
          isFreshAppOpen: !sessionConvId,
        });
        setUserProfile(cached.profile);
        setScreen(cached.profile.settings.general.startupScreen || 'home');
        setActiveConversationId(resolvedConvId);
        setStore(cachedHydrated);
        setActiveProjectId(cachedHydrated.projects[0]?.id || '');
        setWorkspaceLoading(false);
        setAuthReady(true);
      } else {
        setWorkspaceLoading(true);
        setAuthReady(true);
      }

      try {
        const snap = await loadUserWorkspace(user.uid);
        if (cancelled) return;
        const profile = snap.profile ?? (await ensureUserProfileDoc(user));
        if (cancelled) return;
        setUserProfile(profile);

        const hydrated: PersistedState = {
          version: 1,
          activeAssistant: profile.activeAssistant || 'jarvis',
          conversations: snap.conversations.filter(
            (c) => !pendingDeletedConvIdsRef.current.has(c.id),
          ),
          memories: snap.memories,
          projects: snap.projects,
          settings: profile.settings,
        };
        remoteMemoryIdsRef.current = snap.remoteMemoryIds;
        remoteConvIdsRef.current = snap.remoteConversationIds;
        remoteProjectIdsRef.current = snap.remoteProjectIds;
        lastSyncedPrefsSigRef.current = computeEntitySyncSignature({
          settings: hydrated.settings,
          activeAssistant: hydrated.activeAssistant,
        });
        lastSyncedMemSigRef.current = new Map(
          hydrated.memories.map((m) => [m.id, computeEntitySyncSignature(m)]),
        );
        lastSyncedConvSigRef.current = new Map(
          hydrated.conversations.map((c) => [c.id, computeEntitySyncSignature(c)]),
        );
        lastSyncedProjSigRef.current = new Map(
          hydrated.projects.map((p) => [p.id, computeEntitySyncSignature(p)]),
        );
        prevSyncSnapshotRef.current = hydrated;

        if (!hasWarmCache) {
          setScreen(profile.settings.general.startupScreen || 'home');
          const resolvedConvId = resolveInitialConversationId({
            sessionConvId,
            conversations: hydrated.conversations,
            isFreshAppOpen: !sessionConvId,
          });
          setActiveConversationId(resolvedConvId);
          setStore(hydrated);
          setActiveProjectId(snap.projects[0]?.id || '');
          saveCachedWorkspaceSnapshot(user.uid, profile, hydrated);
        } else {
          // Reconcile cloud snapshot cleanly without losing newer local chats, memories, or projects
          const opts = { excludeConversationIds: pendingDeletedConvIdsRef.current };
          const mergedState = reconcileWorkspaceSnapshots(storeRef.current, hydrated, opts);
          setStore((current) => reconcileWorkspaceSnapshots(current, hydrated, opts));
          saveCachedWorkspaceSnapshot(user.uid, profile, mergedState);
        }

        syncEnabledRef.current = Boolean(user?.uid && user.emailVerified);
      } catch (err) {
        if (!hasWarmCache) {
          const cleanMsg = cleanErrorMessage(err);
          if (!cleanMsg.toLowerCase().includes('offline')) {
            setErrorBanner(cleanMsg);
          }
        }
      } finally {
        if (!cancelled) setWorkspaceLoading(false);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [syncNonce]);

  // Serialized, fault-isolated Firestore sync so one failed write never blocks chats or memories
  const flushCloudSync = useCallback(async () => {
    const user = firebaseUserRef.current;
    const profile = userProfileRef.current;
    const uid = user?.uid;
    if (
      !syncEnabledRef.current ||
      !uid ||
      !user?.emailVerified ||
      !profile?.onboardingCompleted
    ) {
      return;
    }
    if (syncInFlightRef.current) {
      syncPendingRef.current = true;
      return;
    }

    syncInFlightRef.current = true;
    try {
      do {
        syncPendingRef.current = false;
        const curr = storeRef.current;
        const activeUser = firebaseUserRef.current;
        const activeProfile = userProfileRef.current;
        if (
          !activeUser?.uid ||
          activeUser.uid !== uid ||
          !activeProfile?.onboardingCompleted ||
          !syncEnabledRef.current
        ) {
          break;
        }

        const logSyncError = (label: string, err: unknown) => {
          const msg = cleanErrorMessage(err);
          if (msg.toLowerCase().includes('offline')) {
            console.info(`Firestore ${label} queued offline:`, msg);
          } else {
            console.error(`Firestore ${label} sync error:`, err);
            setErrorBanner((prev) => prev || `Cloud sync error (${label}): ${msg}`);
          }
        };

        // 1. User preferences & active assistant
        const prefsSig = computeEntitySyncSignature({
          settings: curr.settings,
          activeAssistant: curr.activeAssistant,
        });
        if (prefsSig !== lastSyncedPrefsSigRef.current) {
          try {
            await syncUserPreferences(uid, curr.settings, curr.activeAssistant);
            lastSyncedPrefsSigRef.current = prefsSig;
          } catch (err) {
            logSyncError('preferences', err);
          }
        }

        // 2. Memories (deletes first, then creates/updates)
        const currMemIds = new Set(curr.memories.map((m) => m.id));
        const deletedMemIds = Array.from(remoteMemoryIdsRef.current).filter(
          (id) => !currMemIds.has(id),
        );
        if (deletedMemIds.length > 0) {
          try {
            await deleteMemoryDocsBatch(uid, deletedMemIds);
            for (const id of deletedMemIds) {
              remoteMemoryIdsRef.current.delete(id);
              lastSyncedMemSigRef.current.delete(id);
            }
          } catch (err) {
            logSyncError('memory delete', err);
          }
        }
        for (const mem of curr.memories) {
          const sig = computeEntitySyncSignature(mem);
          const isNew = !remoteMemoryIdsRef.current.has(mem.id);
          if (!isNew && lastSyncedMemSigRef.current.get(mem.id) === sig) continue;
          try {
            await upsertMemoryDoc(uid, mem, isNew);
            remoteMemoryIdsRef.current.add(mem.id);
            lastSyncedMemSigRef.current.set(mem.id, sig);
          } catch (err) {
            logSyncError(`memory ${mem.id}`, err);
          }
        }

        // 3. Conversations (deletes first, then creates/updates)
        const currConvIds = new Set(curr.conversations.map((c) => c.id));
        const deletedConvIdSet = new Set<string>();
        for (const id of remoteConvIdsRef.current) {
          if (!currConvIds.has(id)) deletedConvIdSet.add(id);
        }
        for (const id of pendingDeletedConvIdsRef.current) {
          if (!currConvIds.has(id)) deletedConvIdSet.add(id);
        }
        const deletedConvIds = Array.from(deletedConvIdSet);
        if (deletedConvIds.length > 0) {
          try {
            await deleteConversationDocsBatch(uid, deletedConvIds);
            for (const id of deletedConvIds) {
              remoteConvIdsRef.current.delete(id);
              lastSyncedConvSigRef.current.delete(id);
              pendingDeletedConvIdsRef.current.delete(id);
            }
            savePendingDeletedConvIds(uid, pendingDeletedConvIdsRef.current);
          } catch (err) {
            logSyncError('conversation delete', err);
          }
        }
        for (const conv of curr.conversations) {
          if (pendingDeletedConvIdsRef.current.has(conv.id)) continue;
          const sig = computeEntitySyncSignature(conv);
          const isNew = !remoteConvIdsRef.current.has(conv.id);
          if (!isNew && lastSyncedConvSigRef.current.get(conv.id) === sig) continue;
          try {
            await upsertConversationDoc(uid, conv, isNew);
            remoteConvIdsRef.current.add(conv.id);
            lastSyncedConvSigRef.current.set(conv.id, sig);
          } catch (err) {
            logSyncError(`conversation ${conv.id}`, err);
          }
        }

        // 4. Projects (deletes first, then creates/updates)
        const currProjIds = new Set(curr.projects.map((p) => p.id));
        const deletedProjIds = Array.from(remoteProjectIdsRef.current).filter(
          (id) => !currProjIds.has(id),
        );
        if (deletedProjIds.length > 0) {
          try {
            await deleteProjectDocsBatch(uid, deletedProjIds);
            for (const id of deletedProjIds) {
              remoteProjectIdsRef.current.delete(id);
              lastSyncedProjSigRef.current.delete(id);
            }
          } catch (err) {
            logSyncError('project delete', err);
          }
        }
        for (const proj of curr.projects) {
          const sig = computeEntitySyncSignature(proj);
          const isNew = !remoteProjectIdsRef.current.has(proj.id);
          if (!isNew && lastSyncedProjSigRef.current.get(proj.id) === sig) continue;
          try {
            await upsertProjectDoc(uid, proj, isNew);
            remoteProjectIdsRef.current.add(proj.id);
            lastSyncedProjSigRef.current.set(proj.id, sig);
          } catch (err) {
            logSyncError(`project ${proj.id}`, err);
          }
        }

        prevSyncSnapshotRef.current = curr;
        saveCachedWorkspaceSnapshot(
          uid,
          { ...activeProfile, settings: curr.settings, activeAssistant: curr.activeAssistant },
          curr,
        );
      } while (syncPendingRef.current);
    } finally {
      syncInFlightRef.current = false;
    }
  }, []);

  // Fast local cache persistence (even during streaming) so reloads never lose active chats
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid || !userProfile?.onboardingCompleted) return;
    const timer = window.setTimeout(() => {
      const curr = storeRef.current;
      saveCachedWorkspaceSnapshot(
        uid,
        { ...userProfile, settings: curr.settings, activeAssistant: curr.activeAssistant },
        curr,
      );
    }, 150);
    return () => window.clearTimeout(timer);
  }, [store, firebaseUser, userProfile]);

  // Debounced Firestore cloud sync (450ms after edits or immediately after stream completes)
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (
      !syncEnabledRef.current ||
      !uid ||
      !firebaseUser?.emailVerified ||
      !userProfile?.onboardingCompleted ||
      isStreaming
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      void flushCloudSync();
    }, 450);
    return () => window.clearTimeout(timer);
  }, [store, isStreaming, firebaseUser, userProfile, flushCloudSync]);

  // Flush pending cloud sync when user switches tabs, backgrounds the app, or closes the page
  useEffect(() => {
    const handleFlush = () => {
      if (!isStreamingRef.current) {
        const uid = firebaseUserRef.current?.uid;
        const profile = userProfileRef.current;
        if (uid && profile?.onboardingCompleted) {
          const curr = storeRef.current;
          saveCachedWorkspaceSnapshot(
            uid,
            { ...profile, settings: curr.settings, activeAssistant: curr.activeAssistant },
            curr,
          );
        }
      }
      void flushCloudSync();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') handleFlush();
    };
    const onOnline = () => {
      void flushCloudSync();
    };
    window.addEventListener('pagehide', handleFlush);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', handleFlush);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flushCloudSync]);

  // Real-time cross-device Firestore synchronization (conversations, memories, projects)
  const activeSyncUid = isEmailVerified && firebaseUser ? firebaseUser.uid : '';
  useEffect(() => {
    if (!activeSyncUid) return;

    const getTimeMs = (iso?: string) => {
      if (!iso) return 0;
      const ts = new Date(iso).getTime();
      return Number.isNaN(ts) ? 0 : ts;
    };

    const unsubConvs = subscribeToUserConversations(activeSyncUid, (event) => {
      if (!syncEnabledRef.current) return;
      const removedSet = new Set(event.removedIds);

      for (const remId of removedSet) {
        remoteConvIdsRef.current.delete(remId);
        lastSyncedConvSigRef.current.delete(remId);
      }

      const incomingMap = new Map(event.conversations.map((c) => [c.id, c]));
      for (const confirmedId of event.confirmedRemoteIds) {
        remoteConvIdsRef.current.add(confirmedId);
        const remoteConv = incomingMap.get(confirmedId);
        if (remoteConv && !pendingDeletedConvIdsRef.current.has(confirmedId)) {
          lastSyncedConvSigRef.current.set(confirmedId, computeEntitySyncSignature(remoteConv));
        }
      }

      setStore((prev) => {
        let changed = false;
        const nextMap = new Map<string, Conversation>();
        for (const local of prev.conversations) {
          if (removedSet.has(local.id) && !event.hasPendingWrites) {
            changed = true;
            continue;
          }
          if (pendingDeletedConvIdsRef.current.has(local.id)) {
            changed = true;
            continue;
          }
          nextMap.set(local.id, local);
        }

        for (const remote of event.conversations) {
          if (pendingDeletedConvIdsRef.current.has(remote.id)) continue;
          // Never overwrite the exact conversation currently streaming on this device
          if (isStreamingRef.current && streamingConvIdRef.current === remote.id) continue;

          const local = nextMap.get(remote.id);
          if (!local) {
            nextMap.set(remote.id, remote);
            changed = true;
            continue;
          }
          const remoteTs = getTimeMs(remote.updatedAt);
          const localTs = getTimeMs(local.updatedAt);
          const remoteWins =
            remoteTs > localTs ||
            (remoteTs === localTs && remote.messages.length > local.messages.length);
          if (remoteWins) {
            const localSig = computeEntitySyncSignature(local);
            const remoteSig = computeEntitySyncSignature(remote);
            if (localSig !== remoteSig) {
              nextMap.set(remote.id, remote);
              changed = true;
            }
          }
        }

        if (!changed) return prev;
        return { ...prev, conversations: sortConversationsByUpdatedAt(Array.from(nextMap.values())) };
      });

      if (removedSet.size > 0 && !event.hasPendingWrites) {
        setActiveConversationIdRaw((curr) => {
          if (curr && removedSet.has(curr)) {
            if (typeof window !== 'undefined') {
              try {
                window.sessionStorage.removeItem(SESSION_CONV_STORAGE_KEY);
              } catch {}
            }
            return '';
          }
          return curr;
        });
      }
    });

    const unsubMemories = subscribeToUserMemories(activeSyncUid, (event) => {
      if (!syncEnabledRef.current) return;
      const removedSet = new Set(event.removedIds);
      for (const remId of removedSet) {
        remoteMemoryIdsRef.current.delete(remId);
        lastSyncedMemSigRef.current.delete(remId);
      }
      const incomingMap = new Map(event.memories.map((m) => [m.id, m]));
      for (const confirmedId of event.confirmedRemoteIds) {
        remoteMemoryIdsRef.current.add(confirmedId);
        const rm = incomingMap.get(confirmedId);
        if (rm) {
          lastSyncedMemSigRef.current.set(confirmedId, computeEntitySyncSignature(rm));
        }
      }
      setStore((prev) => {
        let changed = false;
        const nextMap = new Map<string, MemoryItem>();
        for (const lm of prev.memories) {
          if (removedSet.has(lm.id)) {
            changed = true;
            continue;
          }
          nextMap.set(lm.id, lm);
        }
        for (const rm of event.memories) {
          const lm = nextMap.get(rm.id);
          if (!lm || getTimeMs(rm.updatedAt) > getTimeMs(lm.updatedAt)) {
            if (!lm || computeEntitySyncSignature(lm) !== computeEntitySyncSignature(rm)) {
              nextMap.set(rm.id, rm);
              changed = true;
            }
          }
        }
        if (!changed) return prev;
        const sorted = Array.from(nextMap.values()).sort(
          (a, b) => getTimeMs(b.updatedAt) - getTimeMs(a.updatedAt),
        );
        return { ...prev, memories: sorted };
      });
    });

    const unsubProjects = subscribeToUserProjects(activeSyncUid, (event) => {
      if (!syncEnabledRef.current) return;
      const removedSet = new Set(event.removedIds);
      for (const remId of removedSet) {
        remoteProjectIdsRef.current.delete(remId);
        lastSyncedProjSigRef.current.delete(remId);
      }
      const incomingMap = new Map(event.projects.map((p) => [p.id, p]));
      for (const confirmedId of event.confirmedRemoteIds) {
        remoteProjectIdsRef.current.add(confirmedId);
        const rp = incomingMap.get(confirmedId);
        if (rp) {
          lastSyncedProjSigRef.current.set(confirmedId, computeEntitySyncSignature(rp));
        }
      }
      setStore((prev) => {
        let changed = false;
        const nextMap = new Map<string, Project>();
        for (const lp of prev.projects) {
          if (removedSet.has(lp.id)) {
            changed = true;
            continue;
          }
          nextMap.set(lp.id, lp);
        }
        for (const rp of event.projects) {
          const lp = nextMap.get(rp.id);
          if (!lp || getTimeMs(rp.updatedAt) > getTimeMs(lp.updatedAt)) {
            if (!lp || computeEntitySyncSignature(lp) !== computeEntitySyncSignature(rp)) {
              nextMap.set(rp.id, rp);
              changed = true;
            }
          }
        }
        if (!changed) return prev;
        const sorted = Array.from(nextMap.values()).sort(
          (a, b) => getTimeMs(b.updatedAt) - getTimeMs(a.updatedAt),
        );
        return { ...prev, projects: sorted };
      });
    });

    return () => {
      unsubConvs();
      unsubMemories();
      unsubProjects();
    };
  }, [activeSyncUid]);

  // Listen to OS color-scheme preference
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Collapse floating sidebars automatically when switching to tablet/mobile viewports
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 1024) {
        setLeftOpen(false);
        setRightOpen(false);
      } else if (window.innerWidth < 1200) {
        setRightOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Detect mobile virtual keyboard via visualViewport so footer stays hidden even before blur/focus transitions
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const updateKeyboard = () => {
      setVirtualKeyboardOpen(window.innerWidth < 768 && vv.height < window.innerHeight * 0.78);
    };
    vv.addEventListener('resize', updateKeyboard);
    return () => vv.removeEventListener('resize', updateKeyboard);
  }, []);

  const effectiveTheme = resolveEffectiveTheme(store.settings.appearance.theme, systemPrefersDark);

  // Sync dark theme & reduce-motion classes on <html> and persist boot theme preference
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', effectiveTheme === 'dark');
    root.classList.toggle('reduce-motion', store.settings.appearance.reduceMotion);
    saveThemePreference(store.settings.appearance.theme);
  }, [effectiveTheme, store.settings.appearance.theme, store.settings.appearance.reduceMotion]);

  // Global keyboard shortcuts matching reference Settings screen
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && inlineSearchOpen) {
        e.preventDefault();
        setInlineSearchOpen(false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        if (e.altKey) setRightOpen((v) => !v);
        else setLeftOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setInlineSearchOpen(false);
        setQuickSearchOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n' && screen === 'home') {
        e.preventDefault();
        setInlineSearchOpen(false);
        const conv = createEmptyConversation();
        setStore((prev) => ({ ...prev, conversations: [conv, ...prev.conversations] }));
        setActiveConversationId(conv.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, quickSearchOpen, inlineSearchOpen]);

  const effectiveAssistant = resolveAllowedAssistant(
    store.activeAssistant,
    store.settings.ai.assistantAccess,
  );
  const assistantNames = {
    jarvisName: store.settings.ai.jarvisName,
    haniaName: store.settings.ai.haniaName,
  };

  // Track when the app is closed/backgrounded so reopening after idle opens a clean New Chat
  useEffect(() => {
    const recordHidden = () => {
      try {
        window.localStorage.setItem(LAST_HIDDEN_AT_KEY, String(Date.now()));
      } catch {}
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        recordHidden();
      } else if (document.visibilityState === 'visible') {
        try {
          const raw = window.localStorage.getItem(LAST_HIDDEN_AT_KEY);
          const lastHiddenAt = raw ? Number(raw) : null;
          if (shouldStartFreshChatOnResume(lastHiddenAt, Date.now()) && !isStreaming) {
            setActiveConversationId('');
            setScreen('home');
          }
        } catch {}
      }
    };
    window.addEventListener('pagehide', recordHidden);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', recordHidden);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (liquidToastTimerRef.current !== null) window.clearTimeout(liquidToastTimerRef.current);
    };
  }, [isStreaming, setActiveConversationId]);

  const activeConv = activeConversationId
    ? store.conversations.find((c) => c.id === activeConversationId)
    : undefined;
  const activeProject =
    store.projects.find((p) => p.id === activeProjectId) ?? store.projects[0] ?? null;

  const analyzeWorkspaceTurn = useCallback(
    async (
      convId: string,
      payload: {
        userMessage?: string;
        assistantReply?: string;
        transcript?: string;
        assistantId: AssistantId;
        captureTasks?: boolean;
        captureMemory?: boolean;
      },
    ) => {
      const snap = storeRef.current;
      const conv = snap.conversations.find((c) => c.id === convId);
      const captureMemory =
        payload.captureMemory !== false && snap.settings.ai.memoryEnabled;
      const captureTasks = payload.captureTasks !== false;
      if (!captureMemory && !captureTasks) return;

      setAnalyzingWorkspace(true);
      try {
        const now = new Date();
        const existingTaskPool = [
          ...(conv?.tasks ?? []),
          ...snap.conversations
            .filter((c) => !c.archived && c.id !== convId)
            .flatMap((c) => c.tasks.filter((t) => !t.done)),
        ].slice(0, 30);

        const resp = await fetch(apiUrl('/api/workspace/analyze'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userMessage: payload.userMessage ?? '',
            assistantReply: payload.assistantReply ?? '',
            transcript: payload.transcript ?? '',
            assistantId: payload.assistantId,
            jarvisName: snap.settings.ai.jarvisName,
            haniaName: snap.settings.ai.haniaName,
            captureMemory,
            captureTasks,
            clientNowIso: now.toISOString(),
            clientLocalTime: now.toLocaleString(),
            clientTzOffsetMinutes: now.getTimezoneOffset(),
            existingTasks: existingTaskPool.map((t) => t.text),
            existingTaskItems: existingTaskPool.map((t) => ({
              id: t.id,
              text: t.text,
              dueAt: t.snoozedUntil || t.dueAt,
              done: t.done,
              repeat: t.repeat,
            })),
            existingMemories: snap.memories.map((m) => m.content),
            existingMemoryItems: snap.memories,
          }),
        });
        if (!resp.ok) return;
        const data = (await resp.json()) as {
          title?: string;
          tasks?: Array<{ text: string; meta?: string; dueAt?: string; repeat?: TaskRepeat }>;
          taskUpdates?: Array<{
            action: 'complete' | 'reschedule' | 'delete';
            id: string;
            dueAt?: string;
            repeat?: TaskRepeat;
          }>;
          operations?: MemoryOperation[];
          memories?: Array<{
            title?: string;
            content: string;
            category: MemoryItem['category'];
            scope?: MemoryItem['scope'];
            ownerPersona?: AssistantId;
            section?: MemoryItem['section'];
          }>;
          forgetTargets?: string[];
        };
        let extractedTasks = Array.isArray(data.tasks) ? data.tasks : [];
        const taskUpdates = Array.isArray(data.taskUpdates) ? data.taskUpdates : [];
        const rawOps = Array.isArray(data.operations) ? data.operations : [];
        const extractedMemories = Array.isArray(data.memories) ? data.memories : [];
        const forgetTargets = Array.isArray(data.forgetTargets) ? data.forgetTargets : [];

        // Explicit local reminder fallback if user clearly asked to set a timed/daily reminder but analyzer skipped it
        if (
          captureTasks &&
          extractedTasks.length === 0 &&
          taskUpdates.length === 0 &&
          payload.userMessage &&
          isExplicitReminderIntent(payload.userMessage)
        ) {
          const fallbackDueAt = parseNaturalReminderTime(payload.userMessage, now.getTime());
          const fallbackRepeat = parseReminderRepeat(payload.userMessage);
          if (fallbackDueAt) {
            const cleanFallback = payload.userMessage.replace(/\s+/g, ' ').trim().slice(0, 90);
            if (cleanFallback.length >= 3) {
              extractedTasks = [
                {
                  text: cleanFallback,
                  dueAt: fallbackDueAt,
                  ...(fallbackRepeat ? { repeat: fallbackRepeat } : {}),
                },
              ];
            }
          }
        }

        // Execute structured CRUD operations first when returned by the analyzer
        const opResult =
          captureMemory && rawOps.length > 0
            ? applyMemoryOperations(snap.memories, rawOps, payload.assistantId)
            : null;

        const baseAfterOps = opResult ? opResult.nextMemories : snap.memories;

        const matchedForget =
          forgetTargets.length > 0
            ? findMemoriesToForget(baseAfterOps, forgetTargets, false)
            : [];
        const forgetIds = new Set([
          ...(opResult?.deletedIds ?? []),
          ...matchedForget.map((m) => m.id),
        ]);

        const hasMemoryMutation =
          Boolean(opResult && (opResult.added.length > 0 || opResult.updated.length > 0 || opResult.deletedIds.length > 0)) ||
          extractedMemories.length > 0 ||
          matchedForget.length > 0;

        if (extractedTasks.length === 0 && taskUpdates.length === 0 && !hasMemoryMutation) {
          return;
        }

        let completedAnyTask = false;
        let stoppedActiveReminder = false;

        setStore((prev) => {
          // Reuse exact IDs from opResult instead of re-running applyMemoryOperations (prevents duplicate memory docs).
          let nextMemories = prev.memories;
          if (forgetIds.size > 0) {
            nextMemories = nextMemories.filter((m) => !forgetIds.has(m.id));
          }
          if (opResult && opResult.updated.length > 0) {
            const updatedMap = new Map(opResult.updated.map((u) => [u.id, u]));
            nextMemories = nextMemories.map((m) => updatedMap.get(m.id) ?? m);
          }
          if (opResult && opResult.added.length > 0) {
            const existingIds = new Set(nextMemories.map((m) => m.id));
            const uniqueAdded = opResult.added.filter((a) => !existingIds.has(a.id));
            if (uniqueAdded.length > 0) {
              nextMemories = [...uniqueAdded, ...nextMemories].slice(0, 150);
            }
          }
          if (captureMemory && extractedMemories.length > 0) {
            nextMemories = mergeExtractedMemories(nextMemories, extractedMemories, payload.assistantId);
          }

          let addedTaskCount = 0;
          const updateMap = new Map(taskUpdates.map((u) => [u.id, u]));
          const nowIso = new Date().toISOString();

          const nextConversations = prev.conversations.map((c) => {
            let nextTasks = c.tasks;
            let touched = false;

            if (updateMap.size > 0) {
              const filtered = [];
              for (const task of nextTasks) {
                const upd = updateMap.get(task.id);
                if (!upd) {
                  filtered.push(task);
                  continue;
                }
                touched = true;
                if (upd.action === 'delete') {
                  if (activeReminder?.taskId === task.id) stoppedActiveReminder = true;
                  continue;
                }
                if (upd.action === 'complete') {
                  if (!task.done) completedAnyTask = true;
                  if (activeReminder?.taskId === task.id) stoppedActiveReminder = true;
                  if (task.repeat && task.repeat !== 'none') {
                    const nextDue = computeNextRepeatDueAt(
                      task.snoozedUntil || task.dueAt,
                      task.repeat,
                      now.getTime(),
                    );
                    if (nextDue) {
                      filtered.push({
                        ...task,
                        dueAt: nextDue,
                        snoozedUntil: undefined,
                        reminded: false,
                        done: false,
                      });
                      continue;
                    }
                  }
                  filtered.push({ ...task, done: true, reminded: true });
                  continue;
                }
                if (upd.action === 'reschedule' && upd.dueAt && !Number.isNaN(new Date(upd.dueAt).getTime())) {
                  if (activeReminder?.taskId === task.id) stoppedActiveReminder = true;
                  filtered.push({
                    ...task,
                    dueAt: new Date(upd.dueAt).toISOString(),
                    snoozedUntil: undefined,
                    reminded: false,
                    done: false,
                    ...(upd.repeat ? { repeat: upd.repeat === 'none' ? undefined : upd.repeat } : {}),
                  });
                  continue;
                }
                filtered.push(task);
              }
              nextTasks = filtered;
            }

            if (c.id === convId && extractedTasks.length > 0) {
              const merged = mergeExtractedTasks(
                nextTasks,
                extractedTasks,
                payload.assistantId,
                payload.userMessage,
                now.getTime(),
              );
              addedTaskCount = merged.length - nextTasks.length;
              if (addedTaskCount > 0) touched = true;
              nextTasks = merged;
            }

            let nextTitle = c.title;
            if (
              c.id === convId &&
              data.title &&
              typeof data.title === 'string' &&
              data.title.trim() &&
              (c.title === 'New conversation' ||
                c.messages.length <= 4 ||
                c.title.endsWith('…') ||
                c.title.endsWith('...') ||
                c.title.length > 35)
            ) {
              nextTitle = data.title.trim().slice(0, 45);
              touched = true;
            }

            return touched ? { ...c, title: nextTitle, tasks: nextTasks, updatedAt: nowIso } : c;
          });

          if (completedAnyTask && prev.settings.general.soundEffectsEnabled !== false) {
            playAppSound('task_done', {
              enabled: true,
              volume: prev.settings.general.soundVolume ?? 0.85,
            });
          } else if (addedTaskCount > 0 && prev.settings.general.soundEffectsEnabled !== false) {
            playAppSound('task_created', {
              enabled: true,
              volume: prev.settings.general.soundVolume ?? 0.85,
            });
          } else if (
            ((opResult && (opResult.added.length > 0 || opResult.updated.length > 0)) ||
              extractedMemories.length > 0) &&
            prev.settings.general.soundEffectsEnabled !== false
          ) {
            playAppSound('memory_saved', {
              enabled: true,
              volume: (prev.settings.general.soundVolume ?? 0.85) * 0.75,
            });
          }

          return {
            ...prev,
            conversations: nextConversations,
            memories: nextMemories,
          };
        });

        if (stoppedActiveReminder) {
          stopAppSound('task_reminder');
          reminderVoiceAudioRef.current?.pause();
          setActiveReminder(null);
        }
      } catch {
        // Silent fallback if offline or API not configured
      } finally {
        setAnalyzingWorkspace(false);
      }
    },
    [firebaseUser, activeReminder],
  );

  const streamAssistantReply = useCallback(
    async (
      convId: string,
      promptText: string,
      assistantId: AssistantId,
      via: 'typed' | 'voice',
      attachments?: ChatAttachment[],
      options?: { preferFallback?: boolean; skillId?: string },
    ) => {
      abortRef.current?.abort();
      const myRunId = streamRunIdRef.current + 1;
      streamRunIdRef.current = myRunId;
      const isCurrentRun = () => streamRunIdRef.current === myRunId;
      const controller = new AbortController();
      abortRef.current = controller;

      const snapshot = storeRef.current;
      const targetConv = snapshot.conversations.find((c) => c.id === convId);
      const rawHistory = (targetConv?.messages ?? [])
        .filter(
          (m) =>
            (m.role === 'user' || m.role === 'assistant') &&
            (m.content.trim() || (m.attachments?.length ?? 0) > 0),
        )
        .slice(-18);
      const dedupedHistory =
        rawHistory.length > 0 &&
        rawHistory[rawHistory.length - 1].role === 'user' &&
        (rawHistory[rawHistory.length - 1].content === promptText ||
          buildModelPromptWithAttachments(
            rawHistory[rawHistory.length - 1].content,
            rawHistory[rawHistory.length - 1].attachments,
          ) === promptText)
          ? rawHistory.slice(0, -1)
          : rawHistory;
      const history = dedupedHistory.map((m) => ({
        role: m.role as 'user' | 'assistant',
        assistantId: m.assistantId,
        content: buildCompactHistoryContent(m.content, m.attachments),
        hasSources: Array.isArray(m.sources) && m.sources.length > 0,
      }));

      const images = (attachments ?? [])
        .filter((a) => a.kind === 'image' && typeof a.dataUrl === 'string')
        .slice(0, 4)
        .map((a) => {
          const commaIdx = a.dataUrl!.indexOf(',');
          const rawData = commaIdx >= 0 ? a.dataUrl!.slice(commaIdx + 1) : a.dataUrl!;
          return { data: rawData, mimeType: a.mimeType || 'image/jpeg' };
        })
        .filter((img) => img.data.length > 0);

      const assistantMsgId = `msg_${Date.now().toString(36)}_a`;
      const now = new Date().toISOString();

      setStore((prev) => ({
        ...prev,
        conversations: sortConversationsByUpdatedAt(
          prev.conversations.map((c) =>
            c.id === convId
              ? {
                  ...c,
                  updatedAt: now,
                  messages: [
                    ...c.messages,
                    {
                      id: assistantMsgId,
                      role: 'assistant',
                      assistantId,
                      content: '',
                      timestamp: now,
                      via,
                      status: 'streaming',
                      activityEvents: [],
                      ...(options?.skillId ? { activeSkillId: options.skillId } : {}),
                    },
                  ],
                }
              : c,
          ),
        ),
      }));

      streamingConvIdRef.current = convId;
      setIsStreaming(true);
      setErrorBanner(null);
      lastFailedRequestRef.current = null;
      let accumulated = '';
      let activityEventsList: AiActivityEvent[] = [];
      let searchSuggestionsHtml = '';
      let groundedSources: Array<{
        url: string;
        title?: string;
        domain?: string;
        faviconUrl?: string;
        publishedDate?: string;
        snippet?: string;
      }> = [];

      try {
        const nowLocal = new Date();
        const openTasks = snapshot.conversations
          .filter((c) => !c.archived)
          .flatMap((c) => c.tasks)
          .filter((t) => !t.done)
          .slice(0, 20)
          .map((t) => ({
            text: t.text,
            dueAt: formatReminderLabel(t.snoozedUntil || t.dueAt, nowLocal.getTime()) || undefined,
            repeat: t.repeat && t.repeat !== 'none' ? t.repeat : undefined,
          }));

        const reqHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
        const currentUser = firebaseUserRef.current;
        if (currentUser) {
          try {
            const idToken = await currentUser.getIdToken();
            if (idToken) reqHeaders.Authorization = `Bearer ${idToken}`;
          } catch (tokenErr) {
            console.warn('Could not fetch Firebase ID token for chat tools:', tokenErr);
          }
        }
        if (!isCurrentRun() || controller.signal.aborted) return;

        const resp = await fetch(apiUrl('/api/chat'), {
          method: 'POST',
          headers: reqHeaders,
          signal: controller.signal,
          body: JSON.stringify({
            message: promptText,
            assistantId,
            route: assistantId,
            assistantAccess: snapshot.settings.ai.assistantAccess,
            jarvisName: snapshot.settings.ai.jarvisName,
            haniaName: snapshot.settings.ai.haniaName,
            addressMeAs: snapshot.settings.general.addressMeAs,
            responseStyle: snapshot.settings.ai.responseStyle,
            replyLanguage: snapshot.settings.ai.replyLanguage,
            memories: snapshot.settings.ai.useMemoryInReplies ? snapshot.memories : [],
            useMemory: snapshot.settings.ai.useMemoryInReplies,
            webSearchEnabled: snapshot.settings.ai.webSearchEnabled,
            ...(options?.skillId ? { skillId: options.skillId } : {}),
            preferFallback: options?.preferFallback === true,
            clientLocalTime: nowLocal.toLocaleString(),
            openTasks,
            images,
            history,
          }),
        });

        if (!resp.ok || !resp.body) {
          const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || `Request failed (${resp.status}).`);
        }

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        const processEventBlock = (rawEv: string) => {
          const line = rawEv.split('\n').find((l) => l.startsWith('data:'));
          if (!line) return;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) return;
          let payload: {
            type: string;
            text?: string;
            error?: string;
            active?: boolean;
            action?: string;
            id?: string;
            html?: string;
            event?: AiActivityEvent;
            sources?: Array<{
              url: string;
              title?: string;
              domain?: string;
              faviconUrl?: string;
              publishedDate?: string;
              snippet?: string;
            }>;
          };
          try {
            payload = JSON.parse(jsonStr);
          } catch {
            return;
          }
          if (!isCurrentRun()) return;
          if (payload.type === 'activity_event' && payload.event && payload.event.id) {
            const incoming = payload.event;
            const existingIdx = activityEventsList.findIndex((e) => e.id === incoming.id);
            if (existingIdx >= 0) {
              activityEventsList = activityEventsList.map((e, i) =>
                i === existingIdx ? { ...e, ...incoming } : e,
              );
            } else {
              activityEventsList = [...activityEventsList, incoming];
            }
            const evSnap = activityEventsList;
            setStore((prev) => ({
              ...prev,
              conversations: prev.conversations.map((c) =>
                c.id === convId
                  ? {
                      ...c,
                      messages: c.messages.map((m) =>
                        m.id === assistantMsgId ? { ...m, activityEvents: evSnap } : m,
                      ),
                    }
                  : c,
              ),
            }));
          } else if (payload.type === 'search_suggestions' && typeof payload.html === 'string') {
            searchSuggestionsHtml = payload.html;
            const htmlSnap = searchSuggestionsHtml;
            setStore((prev) => ({
              ...prev,
              conversations: prev.conversations.map((c) =>
                c.id === convId
                  ? {
                      ...c,
                      messages: c.messages.map((m) =>
                        m.id === assistantMsgId ? { ...m, searchSuggestionsHtml: htmlSnap } : m,
                      ),
                    }
                  : c,
              ),
            }));
          } else if (payload.type === 'memory_sync') {
            if (payload.action === 'deleted' && typeof payload.id === 'string' && payload.id) {
              const deletedId = payload.id;
              remoteMemoryIdsRef.current.delete(deletedId);
              lastSyncedMemSigRef.current.delete(deletedId);
              setStore((prev) => ({
                ...prev,
                memories: prev.memories.filter((m) => m.id !== deletedId),
              }));
            }
          } else if (payload.type === 'search_status') {
            const isActive = payload.active === true;
            const searchNotice = !isActive && payload.error ? payload.error : undefined;
            setStore((prev) => ({
              ...prev,
              conversations: prev.conversations.map((c) =>
                c.id === convId
                  ? {
                      ...c,
                      messages: c.messages.map((m) =>
                        m.id === assistantMsgId
                          ? {
                              ...m,
                              searching: isActive,
                              ...(searchNotice ? { searchNotice } : {}),
                            }
                          : m,
                      ),
                    }
                  : c,
              ),
            }));
          } else if (payload.type === 'delta' && payload.text) {
            accumulated += payload.text;
            const snap = accumulated;
            setStore((prev) => ({
              ...prev,
              conversations: prev.conversations.map((c) =>
                c.id === convId
                  ? {
                      ...c,
                      messages: c.messages.map((m) =>
                        m.id === assistantMsgId ? { ...m, content: snap, searching: false } : m,
                      ),
                    }
                  : c,
              ),
            }));
          } else if (payload.type === 'sources' && Array.isArray(payload.sources)) {
            groundedSources = payload.sources.filter(
              (s): s is {
                url: string;
                title?: string;
                domain?: string;
                faviconUrl?: string;
                publishedDate?: string;
                snippet?: string;
              } => Boolean(s) && typeof s.url === 'string' && s.url.trim().length > 0,
            );
            const sourcesSnap = groundedSources;
            if (sourcesSnap.length > 0) {
              setStore((prev) => ({
                ...prev,
                conversations: prev.conversations.map((c) =>
                  c.id === convId
                    ? {
                        ...c,
                        messages: c.messages.map((m) =>
                          m.id === assistantMsgId ? { ...m, sources: sourcesSnap } : m,
                        ),
                      }
                    : c,
                ),
              }));
            }
          } else if (payload.type === 'error') {
            throw new Error(payload.error || 'AI service returned an error.');
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done || !isCurrentRun()) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';
          for (const rawEv of events) {
            processEventBlock(rawEv);
          }
        }
        if (buffer.trim() && isCurrentRun()) {
          processEventBlock(buffer);
        }
        if (!isCurrentRun()) return;

        if (!accumulated.trim()) {
          throw new Error('No response was returned by the AI service.');
        }

        const turnSkills = deriveTurnSkills({
          settings: snapshot.settings,
          hasImages: images.length > 0,
          via,
          memoryCount: snapshot.memories.length,
          responseContent: accumulated,
        });

        const doneIso = new Date().toISOString();
        setStore((prev) => ({
          ...prev,
          conversations: sortConversationsByUpdatedAt(
            prev.conversations.map((c) =>
              c.id === convId
                ? {
                    ...c,
                    updatedAt: doneIso,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            content: accumulated,
                            status: 'done',
                            searching: false,
                            skillsUsed: turnSkills,
                            activityEvents: activityEventsList,
                            ...(searchSuggestionsHtml ? { searchSuggestionsHtml } : {}),
                            ...(options?.skillId ? { activeSkillId: options.skillId } : {}),
                            ...(groundedSources.length > 0 ? { sources: groundedSources } : {}),
                          }
                        : m,
                    ),
                  }
                : c,
            ),
          ),
        }));

        // Background AI extraction of automatic follow-up tasks & useful real-time long-term memory
        if (accumulated.trim()) {
          void analyzeWorkspaceTurn(convId, {
            userMessage: promptText,
            assistantReply: accumulated,
            assistantId,
          });
        }

        // Optional automatic voice output on Home replies
        if (snapshot.settings.voice.voiceOutputEnabled && accumulated.trim()) {
          const voice = getVoiceForAssistant(assistantId, snapshot.settings);
          fetch(apiUrl('/api/tts'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: accumulated, assistantId, voice }),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((data: { audioBase64?: string | null; fallback?: string } | null) => {
              if (data?.audioBase64) {
                const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
                audio.volume = snapshot.settings.voice.volume;
                audio.playbackRate = snapshot.settings.voice.speechSpeed;
                audio.play().catch((playErr) => {
                  console.warn('Auto-speak audio playback blocked/failed:', playErr);
                });
              } else if (data?.fallback === 'browser' && 'speechSynthesis' in window) {
                window.speechSynthesis.cancel();
                const utter = new SpeechSynthesisUtterance(
                  accumulated.replace(/```[\s\S]*?```/g, ' ').replace(/[#*_`>]/g, '').slice(0, 1200),
                );
                utter.volume = snapshot.settings.voice.volume;
                utter.rate = snapshot.settings.voice.speechSpeed;
                window.speechSynthesis.speak(utter);
              }
            })
            .catch((ttsErr) => {
              console.warn('Auto-speak TTS request failed:', ttsErr);
            });
        }
      } catch (err) {
        if (controller.signal.aborted) {
          setStore((prev) => ({
            ...prev,
            conversations: prev.conversations.map((c) =>
              c.id === convId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId ? { ...m, status: 'stopped' } : m,
                    ),
                  }
                : c,
            ),
          }));
        } else if (isCurrentRun()) {
          const msg = cleanErrorMessage(err);
          lastFailedRequestRef.current = {
            convId,
            promptText,
            via,
            attachments,
            assistantMsgId,
          };
          if (!msg.toLowerCase().includes('offline')) {
            setErrorBanner(msg);
          }
          if (storeRef.current.settings.general.soundEffectsEnabled !== false) {
            playAppSound('error', {
              enabled: true,
              volume: storeRef.current.settings.general.soundVolume ?? 0.85,
            });
          }
          setStore((prev) => ({
            ...prev,
            conversations: prev.conversations.map((c) =>
              c.id === convId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId ? { ...m, status: 'error', error: msg } : m,
                    ),
                  }
                : c,
            ),
          }));
        }
      } finally {
        if (isCurrentRun()) {
          streamingConvIdRef.current = '';
          setIsStreaming(false);
          abortRef.current = null;
        }
      }
    },
    [analyzeWorkspaceTurn],
  );

  const handleSendMessage = (
    text: string,
    via: 'typed' | 'voice' = 'typed',
    attachments?: ChatAttachment[],
    skillId?: string,
  ) => {
    const trimmed = text.trim();
    const validAttachments = attachments && attachments.length > 0 ? attachments : undefined;
    if (!trimmed && !validAttachments) return;
    const promptForModel = buildModelPromptWithAttachments(trimmed, validAttachments);

    const snap = storeRef.current;
    const convExists = snap.conversations.find((c) => c.id === activeConversationId);
    let targetConvId = convExists?.id;
    const now = new Date().toISOString();
    const turnSkills = deriveTurnSkills({
      settings: snap.settings,
      hasImages: (validAttachments ?? []).some((a) => a.kind === 'image'),
      via,
      memoryCount: snap.memories.length,
    });
    const userMsg = {
      id: `msg_${Date.now().toString(36)}_u`,
      role: 'user' as const,
      content: trimmed,
      timestamp: now,
      via,
      status: 'done' as const,
      attachments: validAttachments,
      skillsUsed: turnSkills,
      ...(skillId ? { activeSkillId: skillId } : {}),
    };

    const forgetIntent = trimmed ? detectForgetIntent(trimmed) : null;
    const immediateForgetIds = new Set<string>();
    if (forgetIntent) {
      if (forgetIntent.isForgetAll) {
        for (const m of snap.memories) immediateForgetIds.add(m.id);
      } else {
        const matches = findMemoriesToForget(
          snap.memories,
          [forgetIntent.topicQuery],
          true,
        );
        for (const m of matches) immediateForgetIds.add(m.id);
      }
      if (immediateForgetIds.size > 0 && firebaseUserRef.current?.uid) {
        const idsToDelete = Array.from(immediateForgetIds);
        void deleteMemoryDocsBatch(firebaseUserRef.current.uid, idsToDelete)
          .then(() => {
            for (const id of idsToDelete) {
              remoteMemoryIdsRef.current.delete(id);
              lastSyncedMemSigRef.current.delete(id);
            }
          })
          .catch((err) => {
            setErrorBanner(`Could not delete memory: ${cleanErrorMessage(err)}`);
          });
      }
    }

    const memCandidate =
      !forgetIntent && snap.settings.ai.memoryEnabled && trimmed
        ? extractMemoryCandidateFromMessage(trimmed)
        : null;

    const applyMemoryTransform = (prevMems: MemoryItem[], prevState: PersistedState) => {
      const base =
        immediateForgetIds.size > 0
          ? prevMems.filter((m) => !immediateForgetIds.has(m.id))
          : prevMems;
      if (!memCandidate) return base;
      const defaultPersona = resolveAllowedAssistant(
        prevState.activeAssistant,
        prevState.settings.ai.assistantAccess,
      );
      const hint = parseMemoryScopeHint(memCandidate, defaultPersona);
      return addMemoryItem(base, hint.cleanedText, 'fact', hint.ownerPersona || defaultPersona, {
        scope: hint.scope,
        ownerPersona: hint.ownerPersona || defaultPersona,
      });
    };

    let nextStore: PersistedState;
    if (!targetConvId) {
      const created = createEmptyConversation();
      created.title = deriveConversationTitle(
        trimmed || validAttachments?.[0]?.name || 'Photo message',
      );
      created.messages = [userMsg];
      created.updatedAt = now;
      targetConvId = created.id;
      nextStore = {
        ...snap,
        conversations: sortConversationsByUpdatedAt([created, ...snap.conversations]),
        memories: applyMemoryTransform(snap.memories, snap),
      };
      setStore(nextStore);
      setActiveConversationId(created.id);
    } else {
      nextStore = {
        ...snap,
        memories: applyMemoryTransform(snap.memories, snap),
        conversations: sortConversationsByUpdatedAt(
          snap.conversations.map((c) =>
            c.id === targetConvId
              ? {
                  ...c,
                  title:
                    c.messages.length === 0
                      ? deriveConversationTitle(
                          trimmed || validAttachments?.[0]?.name || 'Photo message',
                        )
                      : c.title,
                  updatedAt: now,
                  messages: [...c.messages, userMsg],
                }
              : c,
          ),
        ),
      };
      setStore(nextStore);
    }
    storeRef.current = nextStore;

    void streamAssistantReply(
      targetConvId,
      promptForModel,
      resolveAllowedAssistant(nextStore.activeAssistant, nextStore.settings.ai.assistantAccess),
      via,
      validAttachments,
      skillId ? { skillId } : undefined,
    );
  };

  const handleRegenerateLast = () => {
    const snap = storeRef.current;
    const conv = snap.conversations.find((c) => c.id === activeConversationId);
    if (!conv || isStreaming) return;
    const lastUser = [...conv.messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    const lastUserIdx = conv.messages.map((m) => m.id).lastIndexOf(lastUser.id);
    const trimmedMsgs = conv.messages.slice(0, lastUserIdx + 1);
    setErrorBanner(null);
    const nextStore: PersistedState = {
      ...snap,
      conversations: snap.conversations.map((c) =>
        c.id === conv.id ? { ...c, messages: trimmedMsgs } : c,
      ),
    };
    setStore(nextStore);
    storeRef.current = nextStore;
    void streamAssistantReply(
      conv.id,
      buildModelPromptWithAttachments(lastUser.content, lastUser.attachments),
      resolveAllowedAssistant(nextStore.activeAssistant, nextStore.settings.ai.assistantAccess),
      lastUser.via ?? 'typed',
      lastUser.attachments,
    );
  };

  const handleEditMessage = (msgId: string, newText: string) => {
    const snap = storeRef.current;
    const conv = snap.conversations.find((c) => c.id === activeConversationId);
    if (!conv || isStreaming) return;
    const result = replaceUserMessageAndTruncate(conv.messages, msgId, newText);
    if (!result) return;
    const now = new Date().toISOString();
    setErrorBanner(null);
    const nextStore: PersistedState = {
      ...snap,
      conversations: sortConversationsByUpdatedAt(
        snap.conversations.map((c) =>
          c.id === conv.id
            ? {
                ...c,
                messages: result.updatedMessages,
                updatedAt: now,
                title:
                  result.updatedMessages.length === 1
                    ? deriveConversationTitle(result.targetMessage.content)
                    : c.title,
              }
            : c,
        ),
      ),
    };
    setStore(nextStore);
    storeRef.current = nextStore;
    void streamAssistantReply(
      conv.id,
      buildModelPromptWithAttachments(
        result.targetMessage.content,
        result.targetMessage.attachments,
      ),
      resolveAllowedAssistant(nextStore.activeAssistant, nextStore.settings.ai.assistantAccess),
      result.targetMessage.via ?? 'typed',
      result.targetMessage.attachments,
      result.targetMessage.activeSkillId
        ? { skillId: result.targetMessage.activeSkillId }
        : undefined,
    );
  };

  const handleRetryWithFallback = (failedAssistantMsgId?: string) => {
    if (isStreaming) return;
    const snap = storeRef.current;
    const target = resolveRetryTarget(
      snap.conversations,
      activeConversationId || '',
      failedAssistantMsgId,
      lastFailedRequestRef.current,
    );
    if (!target) return;

    setErrorBanner(null);
    const nextStore: PersistedState = {
      ...snap,
      conversations: snap.conversations.map((c) =>
        c.id === target.convId
          ? {
              ...c,
              messages: removeFailedAssistantTurn(c.messages, target.assistantMsgId),
            }
          : c,
      ),
    };
    setStore(nextStore);
    storeRef.current = nextStore;

    void streamAssistantReply(
      target.convId,
      target.promptText,
      resolveAllowedAssistant(nextStore.activeAssistant, nextStore.settings.ai.assistantAccess),
      target.via,
      target.attachments,
      { preferFallback: true },
    );
  };

  const handleExportConversation = (convId: string) => {
    const conv = store.conversations.find((c) => c.id === convId);
    if (!conv) return;
    const blob = new Blob([JSON.stringify(conv, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${conv.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'chat'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportAllData = () => {
    const snapshot = buildExportSnapshot(store);
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jarvis-workspace-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateProject = (input: {
    name: string;
    description: string;
    kind: ProjectKind;
    status: ProjectStatus;
    stack: string[];
    template: 'web' | 'python' | 'blank';
  }) => {
    const now = new Date().toISOString();
    const id = `proj_${Date.now().toString(36)}`;
    const gradients = [
      'linear-gradient(160deg,#F58A4B,#C2511F)',
      'linear-gradient(160deg,#F2A5A0,#D9694F)',
      'linear-gradient(160deg,#E9A25A,#B4481A)',
      'linear-gradient(160deg,#FFC48F,#E0762E)',
    ];
    let project: Project = {
      id,
      name: input.name,
      description: input.description,
      kind: input.kind,
      status: input.status,
      stack: input.stack.length > 0 ? input.stack : [input.template.toUpperCase()],
      tileGradient: gradients[store.projects.length % gradients.length],
      createdAt: now,
      updatedAt: now,
      files: [],
    };
    if (input.template === 'web') {
      project = upsertFileInProject(
        project,
        'index.html',
        `<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <title>${input.name}</title>\n  <link rel="stylesheet" href="styles.css" />\n</head>\n<body>\n  <main class="card">\n    <h1>${input.name}</h1>\n    <p>${input.description}</p>\n    <button id="btn">Click me</button>\n  </main>\n  <script src="app.js"></script>\n</body>\n</html>`,
        false,
      );
      project = upsertFileInProject(
        project,
        'styles.css',
        `body { font-family: system-ui, sans-serif; background: #F7ECDF; color: #2A1F17; display: grid; place-items: center; min-height: 100vh; margin: 0; }\n.card { background: #fff; border: 1px solid #EBD3BC; border-radius: 20px; padding: 28px; max-width: 400px; text-align: center; }\nbutton { background: #C2511F; color: #fff; border: 0; padding: 10px 20px; border-radius: 10px; font-weight: 700; cursor: pointer; }`,
        false,
      );
      project = upsertFileInProject(
        project,
        'app.js',
        `document.getElementById('btn').addEventListener('click', () => console.log('Button clicked in ${input.name}!'));`,
        false,
      );
      project.lastFile = 'index.html';
    } else if (input.template === 'python') {
      project = upsertFileInProject(
        project,
        'main.py',
        `def main():\n    print("Hello from ${input.name}")\n\nif __name__ == "__main__":\n    main()\n`,
        false,
      );
      project.lastFile = 'main.py';
    } else {
      project = upsertFileInProject(
        project,
        'README.md',
        `# ${input.name}\n\n${input.description}\n`,
        false,
      );
      project.lastFile = 'README.md';
    }

    setStore((prev) => ({ ...prev, projects: [project, ...prev.projects] }));
  };

  const isVoiceDark = screen === 'live-voice' && effectiveTheme === 'dark';
  const showRightToggle = screen === 'home' || screen === 'ide';

  const previewSkeleton =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('previewSkeleton') === '1';

  // Keep OS status-bar & desktop PWA titlebar theme-color synchronized edge-to-edge
  useEffect(() => {
    const showingWorkspaceOrSkeleton =
      previewSkeleton ||
      !authReady ||
      workspaceLoading ||
      isEmailVerified;
    const showingLiveWorkspace = Boolean(
      !previewSkeleton && authReady && !workspaceLoading && isEmailVerified,
    );
    const metaTheme = resolvePwaThemeColor({
      isAuthenticatedShell: showingWorkspaceOrSkeleton,
      isVoiceDark: showingLiveWorkspace ? isVoiceDark : false,
      effectiveAssistant,
      effectiveTheme,
    });
    const metaEl = document.querySelector('meta[name="theme-color"]');
    if (metaEl && metaEl.getAttribute('content') !== metaTheme) {
      metaEl.setAttribute('content', metaTheme);
    }
    document.documentElement.style.backgroundColor = metaTheme;
  }, [previewSkeleton, authReady, workspaceLoading, firebaseUser, isVoiceDark, effectiveAssistant, effectiveTheme]);

  const handleToggleTheme = () => {
    setStore((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        appearance: {
          ...prev.settings.appearance,
          theme: effectiveTheme === 'dark' ? 'light' : 'dark',
        },
      },
    }));
  };

  const winterEnabled = store.settings.appearance.winterTheme !== false;

  const handleToggleWinterTheme = () => {
    const nextEnabled = !(store.settings.appearance.winterTheme !== false);
    setStore((prev) => {
      const currentOn = prev.settings.appearance.winterTheme !== false;
      const resolvedNext = !currentOn;
      return {
        ...prev,
        settings: {
          ...prev.settings,
          appearance: {
            ...prev.settings.appearance,
            winterTheme: resolvedNext,
          },
        },
      };
    });
    showLiquidToast({
      title: nextEnabled ? 'Snowfall on' : 'Snowfall off',
      tone: 'info',
    });
  };

  const recentSearchStorageKey = getRecentSearchStorageKey(firebaseUser?.uid);

  useEffect(() => {
    try {
      setRecentSearches(parseRecentSearches(window.localStorage.getItem(recentSearchStorageKey)));
    } catch {
      setRecentSearches([]);
    }
  }, [recentSearchStorageKey]);

  const commitRecentSearch = useCallback(
    (raw: string) => {
      setRecentSearches((prev) => {
        const next = pushRecentSearch(prev, raw);
        try {
          window.localStorage.setItem(recentSearchStorageKey, JSON.stringify(next));
        } catch {}
        return next;
      });
    },
    [recentSearchStorageKey],
  );

  const handleRemoveRecentSearch = useCallback(
    (term: string) => {
      setRecentSearches((prev) => {
        const next = removeRecentSearch(prev, term);
        try {
          window.localStorage.setItem(recentSearchStorageKey, JSON.stringify(next));
        } catch {}
        return next;
      });
    },
    [recentSearchStorageKey],
  );

  const handleClearRecentSearches = useCallback(() => {
    setRecentSearches([]);
    try {
      window.localStorage.removeItem(recentSearchStorageKey);
    } catch {}
  }, [recentSearchStorageKey]);

  const handleOpenInlineSearch = useCallback(() => {
    setQuickSearchOpen(false);
    setInlineSearchQuery('');
    setInlineSearchOpen(true);
  }, []);

  useEffect(() => {
    if (!inlineSearchOpen) return;
    const focusId = window.setTimeout(() => {
      inlineSearchInputRef.current?.focus({ preventScroll: true });
    }, 30);
    return () => window.clearTimeout(focusId);
  }, [inlineSearchOpen]);

  const handleNewConversation = (viaPull = false) => {
    setInlineSearchOpen(false);
    setActiveConversationId('');
    setScreen('home');
    setComposerInputActive(false);
    setErrorBanner(null);
    if (viaPull) {
      showLiquidToast({
        title: 'New chat ready',
        message: 'Previous chat saved in history',
        tone: 'accent',
      });
    }
  };

  const handleSelectScreen = (next: ScreenId) => {
    setInlineSearchOpen(false);
    if (next === 'settings') {
      setSettingsOpen(true);
      setComposerInputActive(false);
      return;
    }
    setSettingsOpen(false);
    if (next !== 'home') setComposerInputActive(false);
    if (next !== 'live-voice') setLiveTranscriptOpen(false);
    setScreen(next);
  };

  const activeConvHasMessages = (activeConv?.messages.length ?? 0) > 0;
  const desktopHeaderTitle =
    screen === 'home' && activeConvHasMessages
      ? activeConv?.title || ''
      : screen === 'ide'
        ? activeProject?.name || ''
        : '';
  // CommandSearchModal (Ctrl+K) handles unified indexing across conversations, projects, files, code & scheduled tasks.

  const isDarkUi = effectiveTheme === 'dark';
  const topButtonBg = isVoiceDark
    ? 'rgba(255,255,255,0.10)'
    : isDarkUi
      ? 'rgba(26,23,31,0.82)'
      : 'rgba(255,253,250,0.86)';
  const topButtonShadow = isVoiceDark
    ? '0 4px 16px rgba(0,0,0,0.40), inset 0 1px 0 rgba(255,255,255,0.14), 0 0 0 0.5px rgba(255,255,255,0.10)'
    : isDarkUi
      ? '0 4px 16px rgba(0,0,0,0.42), inset 0 1px 0 rgba(255,255,255,0.10), 0 0 0 0.5px rgba(255,255,255,0.08)'
      : '0 2px 10px rgba(31,24,18,0.08), 0 1px 2px rgba(31,24,18,0.04), inset 0 1px 0 rgba(255,255,255,0.92), 0 0 0 0.5px rgba(31,24,18,0.07)';
  const topButtonBlur: React.CSSProperties = {
    backdropFilter: 'blur(18px) saturate(170%)',
    WebkitBackdropFilter: 'blur(18px) saturate(170%)',
  };

  const switchAssistant = (id: AssistantId) => {
    setStore((prev) => ({
      ...prev,
      activeAssistant: resolveAllowedAssistant(id, prev.settings.ai.assistantAccess),
    }));
  };

  const renderAssistantSwitch = () => {
    const access = store.settings.ai.assistantAccess;
    if (access !== 'both') {
      const p = ASSISTANT_PROFILES[effectiveAssistant];
      const label = formatAssistantLabel(effectiveAssistant, store.settings);
      return (
        <div
          className="flex h-9 shrink-0 items-center rounded-full p-1"
          style={{
            backgroundColor: topButtonBg,
            boxShadow: topButtonShadow,
            ...topButtonBlur,
          }}
        >
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label={`Active assistant ${label}. Open AI preferences`}
            className="jv-press jv-focus flex h-full items-center gap-1.5 rounded-full border-0 px-3 text-[12px] font-semibold tracking-[-0.01em] whitespace-nowrap transition-all sm:gap-2 sm:px-3.5 sm:text-[12.5px]"
            style={{
              backgroundColor: p.accentHex,
              color: '#FFFFFF',
              boxShadow: `0 2px 8px ${p.accentHex}55, inset 0 1px 0 rgba(255,255,255,0.28)`,
            }}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-white/95 shadow-sm" aria-hidden="true" />
            <span>{label}</span>
          </button>
        </div>
      );
    }

    const activeIdx = effectiveAssistant === 'hania' ? 1 : 0;
    const activeProfile = ASSISTANT_PROFILES[effectiveAssistant];

    return (
      <div
        role="group"
        aria-label="Switch assistant"
        data-testid="assistant-switcher-pill"
        className="relative flex h-9 shrink-0 items-center rounded-full p-[3px]"
        style={{
          backgroundColor: topButtonBg,
          boxShadow: topButtonShadow,
          ...topButtonBlur,
        }}
      >
        {/* Sliding iOS active capsule */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] w-[calc(50%-3px)] rounded-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            transform: `translateX(${activeIdx * 100}%)`,
            background: `linear-gradient(180deg, ${activeProfile.accentHex} 0%, ${activeProfile.accentStrongHex} 100%)`,
            boxShadow: `0 3px 10px ${activeProfile.accentHex}4D, inset 0 1px 0 rgba(255,255,255,0.32)`,
          }}
        />
        {(['jarvis', 'hania'] as AssistantId[]).map((id) => {
          const on = effectiveAssistant === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => switchAssistant(id)}
              className={`jv-press jv-focus relative z-10 flex h-full min-w-[52px] items-center justify-center gap-1 rounded-full border-0 bg-transparent px-2.5 text-[12px] tracking-[-0.01em] whitespace-nowrap transition-colors duration-200 sm:min-w-[74px] sm:gap-1.5 sm:px-3.5 sm:text-[12.5px] ${
                on ? 'font-bold' : 'font-semibold'
              }`}
              style={{
                color: on ? '#FFFFFF' : isVoiceDark ? '#D5C2AE' : 'var(--text-secondary)',
              }}
            >
              <span>{formatAssistantLabel(id, store.settings)}</span>
            </button>
          );
        })}
      </div>
    );
  };

  const resetEdgeDragStyles = () => {
    for (const ref of [leftDrawerTargetsRef, rightDrawerTargetsRef, liveDrawerTargetsRef]) {
      const { aside, backdrop } = ref.current;
      if (aside && aside.style.transition === 'none') {
        aside.style.transition = '';
        aside.style.transform = '';
        aside.style.visibility = '';
      }
      if (backdrop && backdrop.style.transition === 'none') {
        backdrop.style.transition = '';
        backdrop.style.opacity = '';
        backdrop.style.visibility = '';
      }
    }
  };

  const handleRootTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1 || settingsOpen || quickSearchOpen || inlineSearchOpen) {
      swipeStartRef.current = null;
      return;
    }
    const target = e.target as HTMLElement | null;
    const isInteractiveChild = Boolean(
      target?.closest('input, textarea, select, pre, code, [data-testid="hologram-canvas"]'),
    );
    const t = e.touches[0];
    swipeStartRef.current = {
      x: t.clientX,
      y: t.clientY,
      ignore: isInteractiveChild,
      dragMode: null,
      lastDx: 0,
    };
  };

  const handleRootTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    if (!start || start.ignore || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    const vw = window.innerWidth;
    const hasRightPanel = showRightToggle || screen === 'live-voice';
    const currentRightOpen = screen === 'live-voice' ? liveTranscriptOpen : rightOpen;

    if (!start.dragMode) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dx) <= Math.abs(dy) * 1.15) {
        swipeStartRef.current = null;
        return;
      }
      if (!leftOpen && !currentRightOpen) {
        if (dx > 0 && start.x <= Math.min(84, vw * 0.24) && vw < 1024) {
          start.dragMode = 'open-left';
        } else if (
          hasRightPanel &&
          dx < 0 &&
          start.x >= vw - Math.min(84, vw * 0.24) &&
          (screen === 'live-voice' ? vw < 640 : vw < 1024)
        ) {
          start.dragMode = 'open-right';
        } else {
          return;
        }
      } else {
        return;
      }
    }

    if (start.dragMode === 'open-left') {
      const { aside, backdrop } = leftDrawerTargetsRef.current;
      const width = aside?.offsetWidth || Math.min(336, vw * 0.86);
      const clampedDx = Math.max(0, Math.min(width, dx));
      start.lastDx = clampedDx;
      if (aside) {
        aside.style.transition = 'none';
        aside.style.visibility = 'visible';
        aside.style.transform = `translate3d(${-width + clampedDx}px, 0, 0)`;
      }
      if (backdrop) {
        backdrop.style.transition = 'none';
        backdrop.style.visibility = 'visible';
        backdrop.style.opacity = String(clampedDx / width);
      }
    } else if (start.dragMode === 'open-right') {
      const { aside, backdrop } =
        screen === 'live-voice' ? liveDrawerTargetsRef.current : rightDrawerTargetsRef.current;
      const width = aside?.offsetWidth || Math.min(344, vw * 0.88);
      const clampedDx = Math.min(0, Math.max(-width, dx));
      start.lastDx = clampedDx;
      if (aside) {
        aside.style.transition = 'none';
        aside.style.visibility = 'visible';
        aside.style.transform = `translate3d(${width + clampedDx}px, 0, 0)`;
      }
      if (backdrop) {
        backdrop.style.transition = 'none';
        backdrop.style.visibility = 'visible';
        backdrop.style.opacity = String(Math.abs(clampedDx) / width);
      }
    }
  };

  const handleRootTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    resetEdgeDragStyles();
    if (!start || start.ignore || e.changedTouches.length !== 1) return;

    if (start.dragMode === 'open-left') {
      if (start.lastDx > 52) setLeftOpen(true);
      return;
    }
    if (start.dragMode === 'open-right') {
      if (start.lastDx < -52) {
        if (screen === 'live-voice') setLiveTranscriptOpen(true);
        else setRightOpen(true);
      }
      return;
    }

    const t = e.changedTouches[0];
    const hasRightPanel = showRightToggle || screen === 'live-voice';
    const currentRightOpen = screen === 'live-voice' ? liveTranscriptOpen : rightOpen;
    const action = resolveHorizontalSwipeAction({
      startX: start.x,
      deltaX: t.clientX - start.x,
      deltaY: t.clientY - start.y,
      viewportWidth: window.innerWidth,
      leftOpen,
      rightOpen: currentRightOpen,
      hasRightPanel,
    });
    if (action === 'open-left') setLeftOpen(true);
    else if (action === 'close-left') setLeftOpen(false);
    else if (action === 'open-right') {
      if (screen === 'live-voice') setLiveTranscriptOpen(true);
      else setRightOpen(true);
    } else if (action === 'close-right') {
      if (screen === 'live-voice') setLiveTranscriptOpen(false);
      else setRightOpen(false);
    }
  };

  const handleRootTouchCancel = () => {
    swipeStartRef.current = null;
    resetEdgeDragStyles();
  };

  const handleSignOut = async () => {
    syncEnabledRef.current = false;
    clearCachedWorkspaceSnapshot(firebaseUser?.uid);
    await signOutNativeGoogle();
    await signOut(auth);
  };

  const handleUpdateProfilePhoto = useCallback(
    async (nextPhotoDataUrl: string | null) => {
      const uid = firebaseUser?.uid;
      if (!uid) return;
      const clean = typeof nextPhotoDataUrl === 'string' && nextPhotoDataUrl.trim() ? nextPhotoDataUrl.trim() : undefined;
      setUserProfile((prev) => {
        if (!prev) return prev;
        const nextProfile: UserProfile = {
          ...prev,
          photoDataUrl: clean,
          updatedAt: new Date().toISOString(),
        };
        saveCachedWorkspaceSnapshot(uid, nextProfile, storeRef.current);
        return nextProfile;
      });
      await updateUserProfilePhoto(uid, clean ?? null);
      showLiquidToast({
        title: clean ? 'Profile photo updated' : 'Profile photo removed',
        tone: 'success',
      });
    },
    [firebaseUser?.uid, showLiquidToast],
  );

  const isLocalhostAutostart =
    typeof window !== 'undefined' &&
    !isCapacitorNative() &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const effectivePreviewUser =
    firebaseUser ??
    (isLocalhostAutostart
      ? ({
          uid: 'local-preview',
          email: 'preview@localhost',
          displayName: 'Preview',
          emailVerified: true,
          providerData: [{ providerId: 'password' }],
        } as unknown as User)
      : null);

  if (previewSkeleton || (!isLocalhostAutostart && (!authReady || workspaceLoading))) {
    return (
      <WorkspaceSkeleton
        effectiveTheme={effectiveTheme}
        onToggleTheme={handleToggleTheme}
        statusText={!authReady ? 'Checking session' : 'Preparing workspace'}
      />
    );
  }

  if (!effectivePreviewUser || (!isLocalhostAutostart && !isEmailVerified)) {
    return (
      <>
        <AuthView
          unverifiedUser={firebaseUser && !isEmailVerified ? firebaseUser : null}
          onVerificationComplete={async () => {
            setAuthRefreshTick((t) => t + 1);
            setSyncNonce((n) => n + 1);
          }}
        />
        <AppUpdatePrompt forceDark />
      </>
    );
  }

  if (!isLocalhostAutostart && userProfile && !userProfile.onboardingCompleted) {
    return (
      <OnboardingView
        user={effectivePreviewUser}
        initialName={userProfile.preferredName || effectivePreviewUser.displayName || ''}
        initialInterests={userProfile.interests}
        onSignOut={handleSignOut}
        onComplete={async (preferredName, interests) => {
          const result = await completeUserOnboarding({
            user: effectivePreviewUser,
            preferredName,
            interests,
            existingProfile: userProfile,
            currentSettings: store.settings,
          });
          for (const mem of result.savedMemories) {
            remoteMemoryIdsRef.current.add(mem.id);
            lastSyncedMemSigRef.current.set(mem.id, computeEntitySyncSignature(mem));
          }
          lastSyncedPrefsSigRef.current = computeEntitySyncSignature({
            settings: result.profile.settings,
            activeAssistant: storeRef.current.activeAssistant,
          });
          setUserProfile(result.profile);
          setStore((prev) => {
            const nextState: PersistedState = {
              ...prev,
              memories: [...result.savedMemories, ...prev.memories],
              settings: result.profile.settings,
            };
            prevSyncSnapshotRef.current = nextState;
            saveCachedWorkspaceSnapshot(effectivePreviewUser.uid, result.profile, nextState);
            return nextState;
          });
          syncEnabledRef.current = true;
        }}
      />
    );
  }

  const providerLabel = effectivePreviewUser.providerData.some((p) => p.providerId === 'google.com')
    ? 'Google'
    : 'Email';
  const accountPhotoUrl = userProfile?.photoDataUrl || effectivePreviewUser.photoURL || null;

  return (
    <div
      onTouchStart={handleRootTouchStart}
      onTouchMove={handleRootTouchMove}
      onTouchEnd={handleRootTouchEnd}
      onTouchCancel={handleRootTouchCancel}
      className={`flex h-[100dvh] max-h-[100dvh] w-full overflow-hidden overscroll-x-none pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] ${
        effectiveAssistant === 'hania' ? 'assistant-hania' : ''
      }`}
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Unified Primary Desktop Sidebar & Mobile Slide-Over Drawer */}
      <PrimarySidebar
        open={leftOpen}
        screen={screen}
        settingsOpen={settingsOpen}
        activeAssistant={effectiveAssistant}
        assistantNames={assistantNames}
        effectiveTheme={effectiveTheme}
        userName={store.settings.general.addressMeAs}
        userPhotoUrl={accountPhotoUrl}
        conversations={store.conversations}
        projects={store.projects}
        activeConversationId={activeConv?.id || ''}
        memoryCount={store.memories.length}
        onSelectScreen={handleSelectScreen}
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleTheme={handleToggleTheme}
        onExportAllData={handleExportAllData}
        onOpenSidebar={() => setLeftOpen(true)}
        onOpenQuickSearch={() => {
          setQuickSearchQuery('');
          setQuickSearchOpen(true);
        }}
        onShowNotice={showLiquidToast}
        onCloseSidebar={() => setLeftOpen(false)}
        onSelectConversation={setActiveConversationId}
        onOpenProject={(projectId) => {
          setActiveProjectId(projectId);
          setScreen('ide');
        }}
        onNewConversation={handleNewConversation}
        onRenameConversation={(id, title) =>
          setStore((prev) => ({
            ...prev,
            conversations: sortConversationsByUpdatedAt(
              prev.conversations.map((c) =>
                c.id === id ? { ...c, title, updatedAt: new Date().toISOString() } : c,
              ),
            ),
          }))
        }
        onTogglePinConversation={(id) =>
          setStore((prev) => ({
            ...prev,
            conversations: sortConversationsByUpdatedAt(
              prev.conversations.map((c) =>
                c.id === id ? { ...c, pinned: !c.pinned } : c,
              ),
            ),
          }))
        }
        onDuplicateConversation={(id) => {
          const orig = storeRef.current.conversations.find((c) => c.id === id);
          if (!orig) return;
          const nowIso = new Date().toISOString();
          const copy: Conversation = {
            ...orig,
            id: `conv_${Date.now().toString(36)}`,
            title: `${orig.title} (Copy)`,
            pinned: false,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          setStore((prev) => ({
            ...prev,
            conversations: sortConversationsByUpdatedAt([copy, ...prev.conversations]),
          }));
          setActiveConversationId(copy.id);
        }}
        onClearConversation={(id) =>
          setStore((prev) => ({
            ...prev,
            conversations: sortConversationsByUpdatedAt(
              prev.conversations.map((c) =>
                c.id === id ? { ...c, messages: [], updatedAt: new Date().toISOString() } : c,
              ),
            ),
          }))
        }
        onDeleteConversation={(id) => {
          if (streamingConvIdRef.current === id) {
            abortRef.current?.abort();
          }
          const uid = firebaseUserRef.current?.uid;
          const profile = userProfileRef.current;
          const nextState: PersistedState = {
            ...storeRef.current,
            conversations: storeRef.current.conversations.filter((c) => c.id !== id),
          };
          pendingDeletedConvIdsRef.current.add(id);
          if (uid) {
            savePendingDeletedConvIds(uid, pendingDeletedConvIdsRef.current);
            if (profile?.onboardingCompleted) {
              saveCachedWorkspaceSnapshot(
                uid,
                { ...profile, settings: nextState.settings, activeAssistant: nextState.activeAssistant },
                nextState,
              );
            }
          }
          setActiveConversationIdRaw((curr) => {
            if (curr === id) {
              try {
                window.sessionStorage.removeItem(SESSION_CONV_STORAGE_KEY);
              } catch {}
              return '';
            }
            return curr;
          });
          setStore((prev) => ({
            ...prev,
            conversations: prev.conversations.filter((c) => c.id !== id),
          }));
          if (uid && firebaseUserRef.current?.emailVerified && profile?.onboardingCompleted) {
            void deleteConversationDoc(uid, id)
              .then(() => {
                remoteConvIdsRef.current.delete(id);
                lastSyncedConvSigRef.current.delete(id);
                pendingDeletedConvIdsRef.current.delete(id);
                savePendingDeletedConvIds(uid, pendingDeletedConvIdsRef.current);
              })
              .catch((err) => {
                const msg = cleanErrorMessage(err);
                console.error('Immediate Firestore conversation delete error (queued for retry):', err);
                setErrorBanner(`Could not sync delete: ${msg}`);
              });
          }
        }}
        onExportConversation={handleExportConversation}
        dragTargetsRef={leftDrawerTargetsRef}
      />

      {/* Right Workspace Column (Outer Canvas Backdrop + Claude-Style Top Bar + Seamless Rounded Sheet) */}
      <div
        className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        style={{
          backgroundColor: isVoiceDark
            ? effectiveAssistant === 'hania'
              ? '#060305'
              : '#030202'
            : 'var(--bg-canvas)',
        }}
      >
        {/* Compact Claude-Style Top Navigation Bar */}
        <header
          className="relative flex min-h-[48px] h-[calc(48px+env(safe-area-inset-top))] shrink-0 items-center justify-between gap-1.5 px-2.5 pt-[env(safe-area-inset-top)] sm:gap-2 sm:px-3.5 md:px-4"
          style={{
            backgroundColor: 'transparent',
            color: isVoiceDark ? '#FFE9D2' : 'var(--text-primary)',
          }}
        >
          {inlineSearchOpen ? (
            /* In-place expanded Search chats bar: Back circle + right-to-left expanding Search pill */
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setInlineSearchOpen(false);
                  setInlineSearchQuery('');
                }}
                aria-label="Back from search"
                data-testid="inline-search-back"
                className="jv-press jv-focus jv-search-back-in flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-0 transition-all"
                style={{
                  backgroundColor: topButtonBg,
                  color: isVoiceDark ? '#FFE9D2' : 'var(--text-primary)',
                  boxShadow: topButtonShadow,
                  ...topButtonBlur,
                }}
              >
                <ArrowLeft size={17} strokeWidth={1.9} />
              </button>

              <div
                className="jv-search-expand-rtl flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full px-3.5"
                style={{
                  backgroundColor: topButtonBg,
                  color: isVoiceDark ? '#FFE9D2' : 'var(--text-primary)',
                  boxShadow: topButtonShadow,
                  ...topButtonBlur,
                }}
              >
                <Search
                  size={17}
                  strokeWidth={1.9}
                  className="shrink-0"
                  style={{ color: isVoiceDark ? '#C9B29A' : 'var(--text-muted)' }}
                  aria-hidden="true"
                />
                <input
                  ref={inlineSearchInputRef}
                  type="search"
                  value={inlineSearchQuery}
                  onChange={(e) => setInlineSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setInlineSearchOpen(false);
                      setInlineSearchQuery('');
                    } else if (e.key === 'Enter' && inlineSearchQuery.trim()) {
                      e.preventDefault();
                      commitRecentSearch(inlineSearchQuery);
                    }
                  }}
                  placeholder="Search chats"
                  aria-label="Search chats"
                  autoComplete="off"
                  className="min-w-0 flex-1 border-0 bg-transparent text-[15px] leading-none font-normal outline-none placeholder:opacity-65 [&::-webkit-search-cancel-button]:hidden"
                  style={{ color: isVoiceDark ? '#FFE9D2' : 'var(--text-primary)' }}
                />
                {inlineSearchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setInlineSearchQuery('');
                      inlineSearchInputRef.current?.focus();
                    }}
                    aria-label="Clear search"
                    className="jv-focus flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-0 bg-transparent transition-colors hover:bg-black/10 dark:hover:bg-white/10"
                    style={{ color: isVoiceDark ? '#C9B29A' : 'var(--text-muted)' }}
                  >
                    <X size={15} strokeWidth={2} />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Left slot: circular 2-line sidebar button (40px aligned on mobile) + back + active title */}
              <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:flex-1 sm:gap-2 sm:pr-20">
                <Tooltip content="Open sidebar (Ctrl+B)" side="bottom">
                  <button
                    type="button"
                    onClick={() => setLeftOpen(true)}
                    aria-label="Open sidebar"
                    data-testid="mobile-sidebar-button"
                    className="jv-press jv-focus flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-0 transition-all hover:scale-[1.03] lg:hidden"
                    style={{
                      backgroundColor: topButtonBg,
                      color: isVoiceDark ? '#FFE9D2' : 'var(--text-primary)',
                      boxShadow: topButtonShadow,
                      ...topButtonBlur,
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <line
                        x1="4.5"
                        y1="7"
                        x2="15.5"
                        y2="7"
                        stroke="currentColor"
                        strokeWidth="1.95"
                        strokeLinecap="round"
                      />
                      <line
                        x1="4.5"
                        y1="13"
                        x2="11.5"
                        y2="13"
                        stroke="currentColor"
                        strokeWidth="1.95"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                </Tooltip>

                {screen === 'brand' && (
                  <button
                    type="button"
                    onClick={() => setScreen('home')}
                    className="jv-press jv-focus flex h-9 shrink-0 items-center gap-1.5 rounded-full border-0 px-3 text-[13px] font-semibold transition-all"
                    style={{
                      backgroundColor: topButtonBg,
                      color: 'var(--text-secondary)',
                      boxShadow: topButtonShadow,
                      ...topButtonBlur,
                    }}
                  >
                    <ArrowLeft size={15} />
                    <span className="hidden sm:inline">Back</span>
                  </button>
                )}

                {desktopHeaderTitle && (
                  <span
                    className="hidden max-w-[200px] truncate px-1 text-[13px] font-semibold xl:max-w-[240px] lg:block"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {desktopHeaderTitle}
                  </span>
                )}
              </div>

              {/* Center slot: Flex-centered on small mobile (<640px) matching 40px height, dead-center on sm+ */}
              <div className="pointer-events-none z-10 flex min-w-0 flex-1 justify-center sm:absolute sm:top-1/2 sm:left-1/2 sm:flex-none sm:-translate-x-1/2 sm:-translate-y-1/2">
                <div className="pointer-events-auto">{renderAssistantSwitch()}</div>
              </div>

              {/* Right slot: Uniform 40px Claude-style action capsule */}
              <div className="relative z-20 flex shrink-0 items-center justify-end gap-1 sm:gap-1.5">
                <PWAInstallButton />

                <div
                  role="group"
                  aria-label="Workspace actions"
                  data-testid="header-actions-pill"
                  className="flex h-9 shrink-0 items-center gap-[3px] rounded-full p-[3px]"
                  style={{
                    backgroundColor: topButtonBg,
                    boxShadow: topButtonShadow,
                    ...topButtonBlur,
                  }}
                >
                  <Tooltip content="Refresh app" side="bottom">
                    <button
                      type="button"
                      onClick={() => window.location.reload()}
                      aria-label="Refresh app"
                      data-testid="header-refresh-button"
                      className="jv-press jv-focus flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border-0 bg-transparent transition-all hover:bg-black/[0.06] active:rotate-90 dark:hover:bg-white/[0.10] lg:hidden"
                      style={{
                        color: isVoiceDark ? '#FFE9D2' : 'var(--text-primary)',
                      }}
                    >
                      <RefreshCw size={14} strokeWidth={2} />
                    </button>
                  </Tooltip>

                  <Tooltip content="Search chats (Ctrl+K)" side="bottom">
                    <button
                      type="button"
                      onClick={handleOpenInlineSearch}
                      aria-label="Search chats"
                      data-testid="header-search-button"
                      className="jv-press jv-focus flex h-[30px] w-[30px] items-center justify-center rounded-full border-0 bg-transparent transition-all hover:bg-black/[0.06] dark:hover:bg-white/[0.10] md:w-[34px]"
                      style={{
                        color: isVoiceDark ? '#FFE9D2' : 'var(--text-primary)',
                      }}
                    >
                      <Search size={15} strokeWidth={2} />
                    </button>
                  </Tooltip>

                  {screen === 'home' && (
                    <Tooltip
                      content={winterEnabled ? 'Turn off snowfall' : 'Turn on snowfall'}
                      side="bottom"
                    >
                      <button
                        type="button"
                        onClick={handleToggleWinterTheme}
                        aria-label={winterEnabled ? 'Turn off snowfall' : 'Turn on snowfall'}
                        aria-pressed={winterEnabled}
                        data-testid="snow-toggle-button"
                        className="jv-press jv-focus flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border-0 transition-all hover:bg-black/[0.06] dark:hover:bg-white/[0.10] md:w-[34px]"
                        style={{
                          backgroundColor: winterEnabled
                            ? isDarkUi || isVoiceDark
                              ? 'rgba(255,255,255,0.14)'
                              : 'rgba(42,31,23,0.08)'
                            : 'transparent',
                          color: isVoiceDark ? '#FFE9D2' : 'var(--text-primary)',
                          boxShadow: winterEnabled
                            ? isDarkUi || isVoiceDark
                              ? 'inset 0 1px 0 rgba(255,255,255,0.16)'
                              : '0 1px 2px rgba(42,31,23,0.06), inset 0 1px 0 rgba(255,255,255,0.65)'
                            : 'none',
                        }}
                      >
                        <SnowflakeToggleIcon active={winterEnabled} size={15} />
                      </button>
                    </Tooltip>
                  )}

                  {showRightToggle && (
                    <Tooltip
                      content={rightOpen ? 'Hide panel (Ctrl+Alt+B)' : 'Show panel (Ctrl+Alt+B)'}
                      side="bottom"
                    >
                      <button
                        type="button"
                        onClick={() => setRightOpen((v) => !v)}
                        aria-label={rightOpen ? 'Close panel' : 'Open panel'}
                        aria-pressed={rightOpen}
                        data-testid="header-panel-toggle"
                        className="jv-press jv-focus flex h-[30px] w-[30px] items-center justify-center rounded-full border-0 transition-all hover:bg-black/[0.06] dark:hover:bg-white/[0.10] md:w-[34px]"
                        style={{
                          backgroundColor: rightOpen
                            ? isDarkUi
                              ? 'rgba(255,255,255,0.14)'
                              : 'var(--bg-active)'
                            : 'transparent',
                          color: rightOpen ? 'var(--accent-strong)' : 'var(--text-primary)',
                          boxShadow: rightOpen
                            ? isDarkUi
                              ? 'inset 0 1px 0 rgba(255,255,255,0.16)'
                              : '0 1px 3px rgba(42,31,23,0.08), inset 0 1px 0 rgba(255,255,255,0.65)'
                            : 'none',
                        }}
                      >
                        <PanelRight size={15} strokeWidth={2} />
                      </button>
                    </Tooltip>
                  )}

                  {screen === 'live-voice' && (
                    <Tooltip
                      content={liveTranscriptOpen ? 'Close transcript' : 'Open transcript'}
                      side="bottom"
                    >
                      <button
                        type="button"
                        onClick={() => setLiveTranscriptOpen((v) => !v)}
                        aria-label={liveTranscriptOpen ? 'Close transcript' : 'Open transcript'}
                        aria-pressed={liveTranscriptOpen}
                        className="jv-press jv-focus flex h-[30px] w-[30px] items-center justify-center rounded-full border-0 transition-all hover:bg-black/[0.06] dark:hover:bg-white/[0.10] md:w-[34px]"
                        style={{
                          backgroundColor: liveTranscriptOpen
                            ? isVoiceDark
                              ? 'rgba(255,194,77,0.22)'
                              : 'var(--bg-active)'
                            : 'transparent',
                          color: liveTranscriptOpen
                            ? isVoiceDark
                              ? '#FFC24D'
                              : 'var(--accent-strong)'
                            : isVoiceDark
                              ? '#FFE9D2'
                              : 'var(--text-primary)',
                          boxShadow: liveTranscriptOpen
                            ? 'inset 0 1px 0 rgba(255,255,255,0.22)'
                            : 'none',
                        }}
                      >
                        <MessageSquare size={15} strokeWidth={2} />
                      </button>
                    </Tooltip>
                  )}
                </div>
              </div>
            </>
          )}
        </header>

        {/* Seamless Symmetrical Curved Workspace Sheet (mobile Live puts capsule below bottom curve; desktop keeps it over sheet) */}
        <div
          data-testid="workspace-curved-sheet"
          className={`relative isolate mx-2 flex min-h-0 flex-1 overflow-hidden rounded-[26px] border transition-[margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] md:mx-2.5 md:mb-2.5 md:rounded-[24px] ${
            inChatLiveActive && screen === 'home'
              ? 'mb-0'
              : 'mb-[calc(8px+env(safe-area-inset-bottom))]'
          } ${!isVoiceDark && screen === 'home' && !inlineSearchOpen ? 'aura-sheet-bg' : ''}`}
          style={{
            backgroundColor: isVoiceDark && !inlineSearchOpen
              ? effectiveAssistant === 'hania'
                ? '#060305'
                : '#030202'
              : screen === 'home' && !inlineSearchOpen
                ? undefined
                : 'var(--bg-editor)',
            borderColor: isVoiceDark && !inlineSearchOpen ? '#24202B' : 'var(--border-card)',
            boxShadow: isVoiceDark && !inlineSearchOpen
              ? '0 8px 32px rgba(0,0,0,0.65)'
              : '0 2px 18px rgba(31,24,18,0.06)',
          }}
        >
          {inlineSearchOpen && (
            <div className="absolute inset-0 z-[40] flex min-h-0 flex-1">
              <InlineSearchSheet
                conversations={store.conversations}
                activeConversationId={activeConv?.id || ''}
                query={inlineSearchQuery}
                effectiveTheme={effectiveTheme}
                footerHidden={true}
                recentSearches={recentSearches}
                onSelectRecentSearch={(term) => {
                  setInlineSearchQuery(term);
                  commitRecentSearch(term);
                  inlineSearchInputRef.current?.focus();
                }}
                onRemoveRecentSearch={(term) => {
                  handleRemoveRecentSearch(term);
                  inlineSearchInputRef.current?.focus();
                }}
                onClearRecentSearches={() => {
                  handleClearRecentSearches();
                  inlineSearchInputRef.current?.focus();
                }}
                onClearQuery={() => {
                  setInlineSearchQuery('');
                  inlineSearchInputRef.current?.focus();
                }}
                onSelectConversation={(convId) => {
                  if (inlineSearchQuery.trim()) {
                    commitRecentSearch(inlineSearchQuery);
                  }
                  setActiveConversationId(convId);
                  setInlineSearchOpen(false);
                  setInlineSearchQuery('');
                  setScreen('home');
                  setComposerInputActive(false);
                }}
                onNewChat={() => {
                  setInlineSearchQuery('');
                  handleNewConversation();
                }}
              />
            </div>
          )}

          {screen === 'home' && (
            <HomeView
              conversations={store.conversations}
              activeConversationId={activeConv?.id || ''}
              activeAssistant={effectiveAssistant}
              memories={store.memories}
              projects={store.projects}
              settings={store.settings}
              rightOpen={rightOpen}
              isStreaming={isStreaming}
              analyzingWorkspace={analyzingWorkspace}
              errorBanner={errorBanner}
              onDismissError={() => setErrorBanner(null)}
              onSelectConversation={(id) => setActiveConversationId(id)}
              onClearConversation={(id) =>
                setStore((prev) => ({
                  ...prev,
                  conversations: prev.conversations.map((c) =>
                    c.id === id ? { ...c, messages: [], updatedAt: new Date().toISOString() } : c,
                  ),
                }))
              }
              onExportConversation={handleExportConversation}
              onToggleTask={(convId, taskId) => {
                const targetTask = storeRef.current.conversations
                  .find((c) => c.id === convId)
                  ?.tasks.find((t) => t.id === taskId);
                if (!targetTask) return;
                if (!targetTask.done) {
                  applyTaskCompleteOrAdvance(convId, taskId);
                  return;
                }
                setStore((prev) => ({
                  ...prev,
                  conversations: prev.conversations.map((c) =>
                    c.id === convId
                      ? {
                          ...c,
                          tasks: c.tasks.map((t) =>
                            t.id === taskId ? { ...t, done: false } : t,
                          ),
                        }
                      : c,
                  ),
                }));
              }}
              onAddTask={(convId, text) => {
                const autoDueAt = parseNaturalReminderTime(text);
                const autoRepeat = parseReminderRepeat(text);
                const nowIso = new Date().toISOString();
                const newTask = {
                  id: `t_${Date.now()}`,
                  text,
                  done: false,
                  source: 'manual' as const,
                  createdAt: nowIso,
                  ...(autoDueAt ? { dueAt: autoDueAt, reminded: false } : {}),
                  ...(autoRepeat ? { repeat: autoRepeat } : {}),
                };
                if (!convId) {
                  const fresh = createEmptyConversation();
                  fresh.title = text.length > 42 ? `${text.slice(0, 42).trim()}…` : text;
                  fresh.tasks = [newTask];
                  fresh.updatedAt = nowIso;
                  setStore((prev) => ({
                    ...prev,
                    conversations: [fresh, ...prev.conversations],
                  }));
                  setActiveConversationId(fresh.id);
                } else {
                  setStore((prev) => ({
                    ...prev,
                    conversations: prev.conversations.map((c) =>
                      c.id === convId
                        ? {
                            ...c,
                            tasks: [...c.tasks, newTask],
                            updatedAt: nowIso,
                          }
                        : c,
                    ),
                  }));
                }
                if (storeRef.current.settings.general.soundEffectsEnabled !== false) {
                  playAppSound('task_created', {
                    enabled: true,
                    volume: storeRef.current.settings.general.soundVolume ?? 0.85,
                  });
                }
              }}
              onAddTasksBatch={(convId, texts) => {
                const cleaned = texts.map((t) => t.trim()).filter(Boolean);
                if (cleaned.length === 0 || !convId) return;
                const nowIso = new Date().toISOString();
                const batchTasks = cleaned.map((text, idx) => ({
                  id: `t_${Date.now()}_${idx}`,
                  text: text.slice(0, 140),
                  done: false,
                  source: 'ai' as const,
                  createdAt: nowIso,
                }));
                let addedCount = 0;
                setStore((prev) => ({
                  ...prev,
                  conversations: prev.conversations.map((c) => {
                    if (c.id !== convId) return c;
                    const unique = batchTasks.filter(
                      (nt) =>
                        !c.tasks.some(
                          (et) => et.text.trim().toLowerCase() === nt.text.trim().toLowerCase(),
                        ),
                    );
                    addedCount = unique.length;
                    return unique.length > 0
                      ? { ...c, tasks: [...c.tasks, ...unique], updatedAt: nowIso }
                      : c;
                  }),
                }));
                showLiquidToast({
                  title: 'Checklist saved',
                  message: `Added ${addedCount || batchTasks.length} ${(addedCount || batchTasks.length) === 1 ? 'task' : 'tasks'} to your list`,
                  tone: 'success',
                });
              }}
              onUpdateTaskReminder={(convId, taskId, dueAt, repeat) =>
                setStore((prev) => ({
                  ...prev,
                  conversations: prev.conversations.map((c) =>
                    c.id === convId
                      ? {
                          ...c,
                          tasks: c.tasks.map((t) => {
                            if (t.id !== taskId) return t;
                            const nextRepeat =
                              repeat !== undefined
                                ? repeat === 'none'
                                  ? undefined
                                  : repeat
                                : t.repeat;
                            const nextDueAt =
                              dueAt !== undefined
                                ? dueAt
                                : repeat && repeat !== 'none' && !t.dueAt
                                  ? new Date(Date.now() + 24 * 60 * 60_000).toISOString()
                                  : t.dueAt;
                            return {
                              ...t,
                              dueAt: dueAt === undefined && repeat === undefined ? undefined : nextDueAt,
                              snoozedUntil: undefined,
                              reminded: false,
                              repeat: dueAt === undefined && repeat === undefined ? undefined : nextRepeat,
                            };
                          }),
                          updatedAt: new Date().toISOString(),
                        }
                      : c,
                  ),
                }))
              }
              onDeleteTask={(convId, taskId) => {
                if (activeReminder?.convId === convId && activeReminder.taskId === taskId) {
                  stopAppSound('task_reminder');
                  setActiveReminder(null);
                }
                setStore((prev) => ({
                  ...prev,
                  conversations: prev.conversations.map((c) =>
                    c.id === convId
                      ? { ...c, tasks: c.tasks.filter((t) => t.id !== taskId) }
                      : c,
                  ),
                }));
              }}
              onExtractWorkspaceIntel={(convId) => {
                const conv = storeRef.current.conversations.find((c) => c.id === convId);
                if (!conv || conv.messages.length === 0) return;
                const transcript = conv.messages
                  .slice(-10)
                  .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
                  .join('\n');
                void analyzeWorkspaceTurn(convId, {
                  transcript,
                  assistantId: resolveAllowedAssistant(
                    storeRef.current.activeAssistant,
                    storeRef.current.settings.ai.assistantAccess,
                  ),
                  captureTasks: true,
                  captureMemory: storeRef.current.settings.ai.memoryEnabled,
                });
              }}
              onLinkProject={(convId, projectId) =>
                setStore((prev) => ({
                  ...prev,
                  conversations: prev.conversations.map((c) =>
                    c.id === convId ? { ...c, projectId } : c,
                  ),
                }))
              }
              onAddMemory={(content, category) => {
                setStore((prev) => ({
                  ...prev,
                  memories: addMemoryItem(
                    prev.memories,
                    content,
                    category,
                    resolveAllowedAssistant(prev.activeAssistant, prev.settings.ai.assistantAccess),
                  ),
                }));
                if (storeRef.current.settings.general.soundEffectsEnabled !== false) {
                  playAppSound('memory_saved', {
                    enabled: true,
                    volume: (storeRef.current.settings.general.soundVolume ?? 0.85) * 0.75,
                  });
                }
              }}
              onDeleteMemory={(id) => {
                setStore((prev) => ({
                  ...prev,
                  memories: prev.memories.filter((m) => m.id !== id),
                }));
              }}
              onSendMessage={handleSendMessage}
              onEditMessage={handleEditMessage}
              onStopGeneration={() => abortRef.current?.abort()}
              onRegenerateLast={handleRegenerateLast}
              onRetryWithFallback={handleRetryWithFallback}
              onUpdateAiSetting={(key, value) =>
                setStore((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, ai: { ...prev.settings.ai, [key]: value } },
                }))
              }
              onUpdateVoiceSetting={(key, value) =>
                setStore((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, voice: { ...prev.settings.voice, [key]: value } },
                }))
              }
              onOpenLiveVoice={() => setScreen('live-voice')}
              onAppendLiveMessage={(role, text, via, attachments) => {
                const now = new Date().toISOString();
                const voiceSkills = deriveTurnSkills({
                  settings: storeRef.current.settings,
                  hasImages: Boolean(attachments?.some((a) => a.kind === 'image')),
                  via,
                  memoryCount: storeRef.current.memories.length,
                  responseContent: text,
                });
                let targetId = activeConv?.id;
                const newMsg = {
                  id: `lv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                  role,
                  assistantId:
                    role === 'assistant'
                      ? resolveAllowedAssistant(
                          storeRef.current.activeAssistant,
                          storeRef.current.settings.ai.assistantAccess,
                        )
                      : undefined,
                  content: text,
                  timestamp: now,
                  via,
                  status: 'done' as const,
                  skillsUsed: voiceSkills,
                  ...(attachments && attachments.length > 0 ? { attachments } : {}),
                };
                if (!targetId) {
                  const created = createEmptyConversation();
                  created.title = deriveConversationTitle(text) || 'Live Voice Chat';
                  created.messages = [newMsg];
                  targetId = created.id;
                  setStore((prev) => ({
                    ...prev,
                    conversations: [created, ...prev.conversations],
                  }));
                  setActiveConversationId(created.id);
                } else {
                  setStore((prev) => ({
                    ...prev,
                    conversations: prev.conversations.map((c) =>
                      c.id === targetId
                        ? {
                            ...c,
                            updatedAt: now,
                            messages: [...c.messages, newMsg],
                          }
                        : c,
                    ),
                  }));
                }
                if (role === 'assistant' && text.trim()) {
                  const convSnap = storeRef.current.conversations.find((c) => c.id === targetId);
                  const lastUser = [...(convSnap?.messages ?? [])]
                    .reverse()
                    .find((m) => m.role === 'user');
                  void analyzeWorkspaceTurn(targetId, {
                    userMessage: lastUser?.content ?? '',
                    assistantReply: text,
                    assistantId: resolveAllowedAssistant(
                      storeRef.current.activeAssistant,
                      storeRef.current.settings.ai.assistantAccess,
                    ),
                  });
                }
              }}
              onOpenProjectInIde={(projectId) => {
                setActiveProjectId(projectId);
                setScreen('ide');
              }}
              onCloseRightPanel={() => setRightOpen(false)}
              onOpenRightPanel={() => setRightOpen(true)}
              onInputActiveChange={setComposerInputActive}
              onNewConversation={() => handleNewConversation(true)}
              liveDockPortalEl={liveDockPortalEl}
              onInChatLiveChange={setInChatLiveActive}
              rightDragTargetsRef={rightDrawerTargetsRef}
            />
          )}

          {screen === 'projects' && (
            <ProjectsHubView
              projects={store.projects}
              activeAssistant={effectiveAssistant}
              assistantDisplayName={resolveAssistantDisplayName(effectiveAssistant, store.settings)}
              onOpenProject={(id) => {
                setActiveProjectId(id);
                setScreen('ide');
              }}
              onCreateProject={handleCreateProject}
              onUpdateProject={(id, patch) =>
                setStore((prev) => ({
                  ...prev,
                  projects: prev.projects.map((p) =>
                    p.id === id ? { ...p, ...patch, updatedAt: new Date().toISOString() } : p,
                  ),
                }))
              }
              onDeleteProject={(id) => {
                const rest = storeRef.current.projects.filter((p) => p.id !== id);
                setStore((prev) => ({
                  ...prev,
                  projects: prev.projects.filter((p) => p.id !== id),
                }));
                setActiveProjectId((curr) => (curr === id ? rest[0]?.id || '' : curr));
              }}
            />
          )}

          {screen === 'ide' && (
            <IdeView
              project={activeProject}
              projects={store.projects}
              activeAssistant={effectiveAssistant}
              memories={store.memories}
              settings={store.settings}
              leftOpen={leftOpen}
              rightOpen={rightOpen}
              onSelectProject={setActiveProjectId}
              onSaveFile={(projectId, path, content) =>
                setStore((prev) => ({
                  ...prev,
                  projects: prev.projects.map((p) =>
                    p.id === projectId ? upsertFileInProject(p, path, content, true) : p,
                  ),
                }))
              }
              onCreateFile={(projectId, path, content = '') =>
                setStore((prev) => ({
                  ...prev,
                  projects: prev.projects.map((p) =>
                    p.id === projectId ? upsertFileInProject(p, path, content, true) : p,
                  ),
                }))
              }
              onCreateFolder={(projectId, path) =>
                setStore((prev) => ({
                  ...prev,
                  projects: prev.projects.map((p) => {
                    if (p.id !== projectId) return p;
                    const node = createFolderNode(path);
                    if (p.files.some((f) => f.path === node.path)) return p;
                    return { ...p, files: [...p.files, node], updatedAt: new Date().toISOString() };
                  }),
                }))
              }
              onDeleteNode={(projectId, path) =>
                setStore((prev) => ({
                  ...prev,
                  projects: prev.projects.map((p) =>
                    p.id === projectId ? deleteNodeFromProject(p, path) : p,
                  ),
                }))
              }
              onOpenProjectsHub={() => setScreen('projects')}
              onCloseRightPanel={() => setRightOpen(false)}
              onSwitchAssistant={switchAssistant}
            />
          )}

          {screen === 'live-voice' && (
            <LiveVoiceView
              activeAssistant={effectiveAssistant}
              effectiveTheme={effectiveTheme}
              memories={store.memories}
              sharedMessages={activeConv?.messages ?? []}
              settings={store.settings}
              chatOpen={liveTranscriptOpen}
              onChatOpenChange={setLiveTranscriptOpen}
              onInputActiveChange={setComposerInputActive}
              onSwitchAssistant={switchAssistant}
              drawerDragTargetsRef={liveDrawerTargetsRef}
              onAppendSharedMessage={(role, text, via) => {
                const now = new Date().toISOString();
                const voiceSkills = deriveTurnSkills({
                  settings: storeRef.current.settings,
                  hasImages: false,
                  via,
                  memoryCount: storeRef.current.memories.length,
                  responseContent: text,
                });
                let targetId = activeConv?.id;
                const newMsg = {
                  id: `lv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                  role,
                  assistantId:
                    role === 'assistant'
                      ? resolveAllowedAssistant(
                          storeRef.current.activeAssistant,
                          storeRef.current.settings.ai.assistantAccess,
                        )
                      : undefined,
                  content: text,
                  timestamp: now,
                  via,
                  status: 'done' as const,
                  skillsUsed: voiceSkills,
                };
                if (!targetId) {
                  const created = createEmptyConversation();
                  created.title = deriveConversationTitle(text) || 'Live Voice Session';
                  created.messages = [newMsg];
                  targetId = created.id;
                  setStore((prev) => ({
                    ...prev,
                    conversations: [created, ...prev.conversations],
                  }));
                  setActiveConversationId(created.id);
                } else {
                  setStore((prev) => ({
                    ...prev,
                    conversations: prev.conversations.map((c) =>
                      c.id === targetId
                        ? {
                            ...c,
                            updatedAt: now,
                            messages: [...c.messages, newMsg],
                          }
                        : c,
                    ),
                  }));
                }
                if (role === 'assistant' && text.trim()) {
                  const convSnap = storeRef.current.conversations.find((c) => c.id === targetId);
                  const lastUser = [...(convSnap?.messages ?? [])]
                    .reverse()
                    .find((m) => m.role === 'user');
                  void analyzeWorkspaceTurn(targetId, {
                    userMessage: lastUser?.content ?? '',
                    assistantReply: text,
                    assistantId: resolveAllowedAssistant(
                      storeRef.current.activeAssistant,
                      storeRef.current.settings.ai.assistantAccess,
                    ),
                  });
                }
              }}
            />
          )}

          {screen === 'brand' && (
            <BrandView
              activeAssistant={effectiveAssistant}
              assistantAccess={store.settings.ai.assistantAccess}
              assistantNames={assistantNames}
              onSelectAssistant={switchAssistant}
            />
          )}

          {screen === 'memory' && (
            <MemoryView
              memories={store.memories}
              activeAssistant={effectiveAssistant}
              onAddMemory={(content, category, options?: AddMemoryOptions) => {
                const defaultPersona = resolveAllowedAssistant(
                  storeRef.current.activeAssistant,
                  storeRef.current.settings.ai.assistantAccess,
                );
                setStore((prev) => ({
                  ...prev,
                  memories: addMemoryItem(
                    prev.memories,
                    content,
                    category,
                    options?.ownerPersona || defaultPersona,
                    options,
                  ),
                }));
                if (storeRef.current.settings.general.soundEffectsEnabled !== false) {
                  playAppSound('memory_saved', {
                    enabled: true,
                    volume: (storeRef.current.settings.general.soundVolume ?? 0.85) * 0.75,
                  });
                }
              }}
              onUpdateMemory={(id, patch) => {
                const nowIso = new Date().toISOString();
                setStore((prev) => ({
                  ...prev,
                  memories: prev.memories.map((m) =>
                    m.id === id ? { ...m, ...patch, updatedAt: nowIso } : m,
                  ),
                }));
              }}
              onDeleteMemory={(id) => {
                setStore((prev) => ({
                  ...prev,
                  memories: prev.memories.filter((m) => m.id !== id),
                }));
              }}
            />
          )}
        </div>

        {/* Mobile-only External Live Voice Bottom Dock — places Live capsule below the mobile curved sheet edge */}
        <div
          ref={setLiveDockPortalEl}
          data-testid="live-bottom-dock"
          className={`relative z-30 shrink-0 transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] md:hidden ${
            inChatLiveActive && screen === 'home'
              ? 'px-3 pt-2 pb-[calc(10px+env(safe-area-inset-bottom))] sm:px-6'
              : ''
          }`}
        />
      </div>

      {/* Centered Claude AI-style Settings Modal */}
      {settingsOpen && (
        <SettingsView
          settings={store.settings}
          memories={store.memories}
          userAccount={{
            uid: effectivePreviewUser.uid,
            email: effectivePreviewUser.email || '',
            displayName: userProfile?.preferredName || effectivePreviewUser.displayName || '',
            photoURL: accountPhotoUrl,
            interests: userProfile?.interests || [],
            providerLabel,
          }}
          onUpdateProfilePhoto={handleUpdateProfilePhoto}
          onSignOut={handleSignOut}
          onSaveSettings={(next: AppSettings) =>
            setStore((prev) => ({
              ...prev,
              settings: next,
              activeAssistant: resolveAllowedAssistant(prev.activeAssistant, next.ai.assistantAccess),
            }))
          }
          onAddMemory={(content, category, options?: AddMemoryOptions) => {
            const defaultPersona = resolveAllowedAssistant(
              storeRef.current.activeAssistant,
              storeRef.current.settings.ai.assistantAccess,
            );
            // Pure state update; serialized flushCloudSync persists to Firestore reliably without StrictMode double-writes.
            setStore((prev) => ({
              ...prev,
              memories: addMemoryItem(
                prev.memories,
                content,
                category,
                options?.ownerPersona || defaultPersona,
                options,
              ),
            }));
            if (storeRef.current.settings.general.soundEffectsEnabled !== false) {
              playAppSound('memory_saved', {
                enabled: true,
                volume: (storeRef.current.settings.general.soundVolume ?? 0.85) * 0.75,
              });
            }
          }}
          onUpdateMemory={(id, patch) => {
            const nowIso = new Date().toISOString();
            setStore((prev) => ({
              ...prev,
              memories: prev.memories.map((m) =>
                m.id === id ? { ...m, ...patch, updatedAt: nowIso } : m,
              ),
            }));
            if (storeRef.current.settings.general.soundEffectsEnabled !== false) {
              playAppSound('memory_saved', {
                enabled: true,
                volume: (storeRef.current.settings.general.soundVolume ?? 0.85) * 0.75,
              });
            }
          }}
          onRunMemoryCommand={async (command: string) => {
            const snap = storeRef.current;
            const defaultPersona = resolveAllowedAssistant(
              snap.activeAssistant,
              snap.settings.ai.assistantAccess,
            );
            const resp = await fetch(apiUrl('/api/workspace/memory-command'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                command,
                existingMemories: snap.memories,
                assistantId: defaultPersona,
                jarvisName: snap.settings.ai.jarvisName,
                haniaName: snap.settings.ai.haniaName,
              }),
            });
            const data = (await resp.json().catch(() => ({}))) as {
              ops?: MemoryOperation[];
              reply?: string;
              error?: string;
            };
            if (!resp.ok) {
              return { ok: false, message: data.error || 'Could not update memory right now.' };
            }
            const ops = Array.isArray(data.ops) ? data.ops : [];
            if (ops.length === 0) {
              return { ok: true, message: data.reply || 'No memory change was needed.' };
            }
            const result = applyMemoryOperations(snap.memories, ops, defaultPersona);
            const deletedSet = new Set(result.deletedIds);
            const updatedMap = new Map(result.updated.map((u) => [u.id, u]));
            setStore((prev) => {
              let next = prev.memories.filter((m) => !deletedSet.has(m.id));
              if (updatedMap.size > 0) {
                next = next.map((m) => updatedMap.get(m.id) ?? m);
              }
              if (result.added.length > 0) {
                const existingIds = new Set(next.map((m) => m.id));
                const fresh = result.added.filter((a) => !existingIds.has(a.id));
                if (fresh.length > 0) {
                  next = [...fresh, ...next].slice(0, 150);
                }
              }
              return { ...prev, memories: next };
            });
            return {
              ok: true,
              message: data.reply || result.summaryLines.join(' · ') || 'Memory updated.',
            };
          }}
          onDeleteMemory={(id) => {
            setStore((prev) => ({
              ...prev,
              memories: prev.memories.filter((m) => m.id !== id),
            }));
          }}
          onClearMemories={() => {
            setStore((prev) => ({ ...prev, memories: [] }));
          }}
          onClearAllHistory={() => {
            const uid = firebaseUserRef.current?.uid;
            const profile = userProfileRef.current;
            const allIds = Array.from(
              new Set([
                ...storeRef.current.conversations.map((c) => c.id),
                ...Array.from(remoteConvIdsRef.current),
              ]),
            );
            for (const id of allIds) {
              pendingDeletedConvIdsRef.current.add(id);
            }
            const nextState: PersistedState = { ...storeRef.current, conversations: [] };
            if (uid) {
              savePendingDeletedConvIds(uid, pendingDeletedConvIdsRef.current);
              if (profile?.onboardingCompleted) {
                saveCachedWorkspaceSnapshot(
                  uid,
                  { ...profile, settings: nextState.settings, activeAssistant: nextState.activeAssistant },
                  nextState,
                );
              }
            }
            setStore((prev) => ({ ...prev, conversations: [] }));
            setActiveConversationId('');
            if (
              uid &&
              firebaseUserRef.current?.emailVerified &&
              profile?.onboardingCompleted &&
              allIds.length > 0
            ) {
              void deleteConversationDocsBatch(uid, allIds)
                .then(() => {
                  for (const id of allIds) {
                    remoteConvIdsRef.current.delete(id);
                    lastSyncedConvSigRef.current.delete(id);
                    pendingDeletedConvIdsRef.current.delete(id);
                  }
                  savePendingDeletedConvIds(uid, pendingDeletedConvIdsRef.current);
                })
                .catch((err) => {
                  console.error('Immediate Firestore clear-all delete error (queued for retry):', err);
                });
            }
          }}
          onExportAllData={handleExportAllData}
          onImportAllData={(jsonText) => {
            const parsed = parseImportSnapshot(jsonText);
            if (!parsed) return false;
            setStore(parsed);
            setActiveConversationId(parsed.conversations[0]?.id || '');
            setActiveProjectId(parsed.projects[0]?.id || '');
            return true;
          }}
          onResetAllData={() => {
            const uid = effectivePreviewUser.uid;
            const memIds = Array.from(remoteMemoryIdsRef.current);
            const convIds = Array.from(
              new Set([
                ...storeRef.current.conversations.map((c) => c.id),
                ...Array.from(remoteConvIdsRef.current),
                ...Array.from(pendingDeletedConvIdsRef.current),
              ]),
            );
            const projIds = Array.from(remoteProjectIdsRef.current);
            remoteMemoryIdsRef.current.clear();
            remoteConvIdsRef.current.clear();
            pendingDeletedConvIdsRef.current.clear();
            remoteProjectIdsRef.current.clear();
            lastSyncedPrefsSigRef.current = '';
            lastSyncedMemSigRef.current.clear();
            lastSyncedConvSigRef.current.clear();
            lastSyncedProjSigRef.current.clear();
            if (uid) {
              void deleteMemoryDocsBatch(uid, memIds);
              void deleteConversationDocsBatch(uid, convIds);
              void deleteProjectDocsBatch(uid, projIds);
              void syncUserPreferences(uid, DEFAULT_SETTINGS, 'jarvis');
            }
            clearPersistedState();
            clearCachedWorkspaceSnapshot(uid);
            clearPendingDeletedConvIds(uid);
            setStore(INITIAL_STATE);
            setActiveConversationId('');
            setActiveProjectId('');
          }}
          onOpenBrand={() => setScreen('brand')}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {/* Unified Command Search Modal */}
      <CommandSearchModal
        open={quickSearchOpen}
        query={quickSearchQuery}
        effectiveTheme={effectiveTheme}
        conversations={store.conversations}
        projects={store.projects}
        onQueryChange={setQuickSearchQuery}
        onClose={() => setQuickSearchOpen(false)}
        onSelectSession={(convId, openRightTasks) => {
          setActiveConversationId(convId);
          handleSelectScreen('home');
          if (openRightTasks) setRightOpen(true);
        }}
        onSelectProject={(projectId, filePath) => {
          setActiveProjectId(projectId);
          if (filePath) {
            setStore((prev) => ({
              ...prev,
              projects: prev.projects.map((p) =>
                p.id === projectId ? { ...p, lastFile: filePath } : p,
              ),
            }));
          }
          setScreen('ide');
        }}
        onSelectArtifact={(convId) => {
          setActiveConversationId(convId);
          handleSelectScreen('home');
        }}
        onRunAction={(action) => {
          if (action === 'new-session') {
            handleNewConversation();
            handleSelectScreen('home');
          } else if (action === 'open-projects') {
            handleSelectScreen('projects');
          } else if (action === 'open-live-voice') {
            handleSelectScreen('live-voice');
          } else if (action === 'open-settings') {
            setSettingsOpen(true);
          }
        }}
        onTogglePinSession={(convId) =>
          setStore((prev) => ({
            ...prev,
            conversations: prev.conversations.map((c) =>
              c.id === convId ? { ...c, pinned: !c.pinned } : c,
            ),
          }))
        }
        onDeleteSession={(convId) => {
          if (streamingConvIdRef.current === convId) {
            abortRef.current?.abort();
          }
          const uid = firebaseUserRef.current?.uid;
          const profile = userProfileRef.current;
          pendingDeletedConvIdsRef.current.add(convId);
          if (uid) savePendingDeletedConvIds(uid, pendingDeletedConvIdsRef.current);
          setActiveConversationIdRaw((curr) => {
            if (curr === convId) {
              try {
                window.sessionStorage.removeItem(SESSION_CONV_STORAGE_KEY);
              } catch {}
              return '';
            }
            return curr;
          });
          setStore((prev) => ({
            ...prev,
            conversations: prev.conversations.filter((c) => c.id !== convId),
          }));
          if (uid && firebaseUserRef.current?.emailVerified && profile?.onboardingCompleted) {
            void deleteConversationDoc(uid, convId)
              .then(() => {
                remoteConvIdsRef.current.delete(convId);
                lastSyncedConvSigRef.current.delete(convId);
                pendingDeletedConvIdsRef.current.delete(convId);
                savePendingDeletedConvIds(uid, pendingDeletedConvIdsRef.current);
              })
              .catch((err) => {
                setErrorBanner(`Could not sync delete: ${cleanErrorMessage(err)}`);
              });
          }
        }}
        onShowNotice={showLiquidToast}
      />
      <LiquidNotificationCenter
        reminder={activeReminder}
        toast={liquidToast}
        accentHex={effectiveAssistant === 'hania' ? '#B84267' : '#C2511F'}
        onDismissReminder={() => {
          if (!activeReminder) return;
          stopAppSound('task_reminder');
          reminderVoiceAudioRef.current?.pause();
          if (activeReminder.repeat && activeReminder.repeat !== 'none') {
            const nextDue = computeNextRepeatDueAt(
              activeReminder.dueAt,
              activeReminder.repeat,
            );
            if (nextDue) {
              const { convId, taskId } = activeReminder;
              setStore((prev) => ({
                ...prev,
                conversations: prev.conversations.map((c) =>
                  c.id === convId
                    ? {
                        ...c,
                        tasks: c.tasks.map((t) =>
                          t.id === taskId
                            ? { ...t, dueAt: nextDue, snoozedUntil: undefined, reminded: false }
                            : t,
                        ),
                        updatedAt: new Date().toISOString(),
                      }
                    : c,
                ),
              }));
            }
          }
          setActiveReminder(null);
        }}
        onCompleteReminder={(convId, taskId) => {
          applyTaskCompleteOrAdvance(convId, taskId);
          showLiquidToast({ title: 'Task completed', tone: 'success' }, 2000);
        }}
        onSnoozeReminder={(convId, taskId) => {
          applyTaskSnooze5m(convId, taskId);
          showLiquidToast({ title: 'Snoozed for 5 minutes', tone: 'info' }, 2000);
        }}
        onDismissToast={() => setLiquidToast(null)}
      />
      <AppUpdatePrompt />
    </div>
  );
}
