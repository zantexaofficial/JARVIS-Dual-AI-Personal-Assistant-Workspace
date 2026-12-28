import type { Conversation, TaskRepeat } from '../types.ts';
import { isCapacitorNative } from './appRelease.ts';

export const ALARM_CHANNEL_ID = 'jarvis_task_alarms_v2';
export const ALARM_RAW_SOUND = 'task_reminder.mp3';
export const ALARM_ACTION_TYPE_ID = 'JARVIS_TASK_REMINDER';
export const TEST_NOTIFICATION_ID = 999001;
const MAX_PENDING_NATIVE_ALARMS = 60;

export interface NativeAlarmSpec {
  id: number;
  convId: string;
  taskId: string;
  title: string;
  body: string;
  atMs: number;
  repeat?: TaskRepeat;
}

interface LocalNotificationScheduleInput {
  id: number;
  title: string;
  body: string;
  sound?: string;
  channelId?: string;
  actionTypeId?: string;
  schedule: {
    at: Date;
    allowWhileIdle?: boolean;
  };
  extra?: Record<string, unknown>;
}

interface PendingNotificationRecord {
  id: number;
  title?: string;
  body?: string;
  sound?: string;
  schedule?: { at?: string | Date };
  extra?: Record<string, unknown>;
}

export interface LocalNotificationsPluginLike {
  schedule: (opts: { notifications: LocalNotificationScheduleInput[] }) => Promise<unknown>;
  cancel: (opts: { notifications: Array<{ id: number }> }) => Promise<void>;
  getPending: () => Promise<{ notifications: PendingNotificationRecord[] }>;
  createChannel?: (opts: {
    id: string;
    name: string;
    description?: string;
    sound?: string;
    importance?: number;
    visibility?: number;
    lights?: boolean;
    lightColor?: string;
    vibration?: boolean;
  }) => Promise<void>;
  registerActionTypes?: (opts: {
    types: Array<{ id: string; actions: Array<{ id: string; title: string }> }>;
  }) => Promise<void>;
  checkPermissions: () => Promise<{ display?: string }>;
  requestPermissions: () => Promise<{ display?: string }>;
  checkExactNotificationSetting?: () => Promise<{ exact_alarm?: string }>;
  changeExactNotificationSetting?: () => Promise<{ exact_alarm?: string }>;
  addListener?: (
    eventName: 'localNotificationActionPerformed' | 'localNotificationReceived',
    cb: (event: {
      actionId?: string;
      id?: number;
      title?: string;
      body?: string;
      extra?: Record<string, unknown>;
      notification?: { id?: number; title?: string; body?: string; extra?: Record<string, unknown> };
    }) => void,
  ) =>
    | Promise<{ remove?: () => Promise<void> | void }>
    | { remove?: () => Promise<void> | void }
    | void;
}

export function getLocalNotificationsPlugin(win?: unknown): LocalNotificationsPluginLike | null {
  const target =
    win !== undefined
      ? win
      : typeof window !== 'undefined'
        ? window
        : undefined;
  if (!target || typeof target !== 'object') return null;
  const cap = (target as { Capacitor?: { Plugins?: Record<string, unknown> } }).Capacitor;
  const plugin = cap?.Plugins?.LocalNotifications as Partial<LocalNotificationsPluginLike> | undefined;
  if (
    !plugin ||
    typeof plugin.schedule !== 'function' ||
    typeof plugin.cancel !== 'function' ||
    typeof plugin.getPending !== 'function'
  ) {
    return null;
  }
  return plugin as LocalNotificationsPluginLike;
}

/**
 * Deterministic positive 32-bit signed Java int ID in [1000, 2147483000]
 * so canceling/updating a task reminder maps cleanly to its exact Android PendingIntent.
 */
export function hashTaskNotificationId(convId: string, taskId: string): number {
  const key = `${convId}:${taskId}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = hash >>> 0;
  return 1000 + (positive % 2147480000);
}

function formatRepeatPrefix(repeat?: TaskRepeat): string {
  if (repeat === 'daily') return 'Daily Reminder';
  if (repeat === 'weekdays') return 'Weekdays Reminder';
  if (repeat === 'weekly') return 'Weekly Reminder';
  return 'Task Alarm';
}

export function buildNativeAlarmScheduleSpecs(
  conversations: Conversation[],
  notificationsEnabled: boolean,
  nowMs: number = Date.now(),
): NativeAlarmSpec[] {
  if (!notificationsEnabled) return [];
  const specs: NativeAlarmSpec[] = [];
  const seenIds = new Set<number>();

  for (const conv of conversations) {
    if (conv.archived) continue;
    for (const task of conv.tasks) {
      if (task.done || task.reminded) continue;
      const targetIso = task.snoozedUntil || task.dueAt;
      if (!targetIso) continue;
      const rawMs = new Date(targetIso).getTime();
      if (Number.isNaN(rawMs)) continue;
      // Only schedule future alarms (allowing small 2s clock skew; foreground scheduler handles already-overdue tasks on resume)
      if (rawMs <= nowMs - 2_000) continue;

      let id = hashTaskNotificationId(conv.id, task.id);
      while (seenIds.has(id) || id === TEST_NOTIFICATION_ID) {
        id += 1;
      }
      seenIds.add(id);

      specs.push({
        id,
        convId: conv.id,
        taskId: task.id,
        title: formatRepeatPrefix(task.repeat),
        body: task.text.trim() || 'Scheduled task reminder',
        atMs: Math.max(nowMs + 1_000, rawMs),
        repeat: task.repeat,
      });
    }
  }

  specs.sort((a, b) => a.atMs - b.atMs);
  return specs.slice(0, MAX_PENDING_NATIVE_ALARMS);
}

let setupDone = false;
let syncChain: Promise<void> = Promise.resolve();

function mapCapPermissionToWeb(display?: string): NotificationPermission {
  if (display === 'granted') return 'granted';
  if (display === 'denied') return 'denied';
  return 'default';
}

export async function ensureNativeNotificationSetup(requestIfPrompt = false): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  const plugin = getLocalNotificationsPlugin();
  if (!plugin) return false;

  if (!setupDone) {
    try {
      await plugin.createChannel?.({
        id: ALARM_CHANNEL_ID,
        name: 'Task & Alarm Reminders',
        description: 'Scheduled background alarms and reminders from JARVIS & HANIA',
        sound: ALARM_RAW_SOUND,
        importance: 5,
        visibility: 1,
        lights: true,
        lightColor: '#FF8A3D',
        vibration: true,
      });
    } catch {
      // Older Android API levels don't use channels
    }
    try {
      await plugin.registerActionTypes?.({
        types: [
          {
            id: ALARM_ACTION_TYPE_ID,
            actions: [
              { id: 'complete', title: 'Done' },
              { id: 'snooze', title: '+5m' },
            ],
          },
        ],
      });
    } catch {
      // Ignore action type registration failure
    }
    setupDone = true;
  }

  try {
    const current = await plugin.checkPermissions();
    if (current.display === 'granted') return true;
    if (requestIfPrompt && current.display !== 'denied') {
      const asked = await plugin.requestPermissions();
      return asked.display === 'granted';
    }
    return false;
  } catch {
    return false;
  }
}

export async function getNativeNotificationStatus(): Promise<{
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  exactAlarm: 'granted' | 'denied' | 'prompt' | 'unknown';
}> {
  const plugin = getLocalNotificationsPlugin();
  if (!isCapacitorNative() || !plugin) {
    return { supported: false, permission: 'unsupported', exactAlarm: 'unknown' };
  }
  await ensureNativeNotificationSetup(false);
  let permission: NotificationPermission = 'default';
  try {
    const p = await plugin.checkPermissions();
    permission = mapCapPermissionToWeb(p.display);
  } catch {
    permission = 'default';
  }
  let exactAlarm: 'granted' | 'denied' | 'prompt' | 'unknown' = 'unknown';
  try {
    const ex = await plugin.checkExactNotificationSetting?.();
    if (ex?.exact_alarm === 'granted') exactAlarm = 'granted';
    else if (ex?.exact_alarm === 'denied') exactAlarm = 'denied';
    else if (ex?.exact_alarm) exactAlarm = 'prompt';
  } catch {
    exactAlarm = 'unknown';
  }
  return { supported: true, permission, exactAlarm };
}

export async function requestNativeNotificationPermissions(): Promise<{
  ok: boolean;
  permission: NotificationPermission | 'unsupported';
  message: string;
}> {
  const plugin = getLocalNotificationsPlugin();
  if (!isCapacitorNative() || !plugin) {
    return {
      ok: false,
      permission: 'unsupported',
      message: 'Native Android notifications are only available inside the installed APK.',
    };
  }
  await ensureNativeNotificationSetup(false);
  try {
    const current = await plugin.checkPermissions();
    let display = current.display;
    if (display !== 'granted') {
      const asked = await plugin.requestPermissions();
      display = asked.display;
    }
    if (display !== 'granted') {
      return {
        ok: false,
        permission: mapCapPermissionToWeb(display),
        message: 'Allow Notifications in Android App Info → Notifications so background alarms can ring.',
      };
    }

    // Check Android 12+ exact alarm setting too
    try {
      const exact = await plugin.checkExactNotificationSetting?.();
      if (exact?.exact_alarm === 'denied') {
        return {
          ok: true,
          permission: 'granted',
          message: 'Notifications allowed. Enable "Alarms & reminders" for exact-second lock-screen alarms.',
        };
      }
    } catch {
      // Ignore on Android <12
    }

    return {
      ok: true,
      permission: 'granted',
      message: 'Android background alarms are active (work even when app is closed or screen is locked).',
    };
  } catch (err) {
    return {
      ok: false,
      permission: 'default',
      message: err instanceof Error ? err.message : 'Could not enable Android notifications.',
    };
  }
}

export async function requestNativeExactAlarmPermission(): Promise<'granted' | 'denied' | 'unknown'> {
  const plugin = getLocalNotificationsPlugin();
  if (!isCapacitorNative() || !plugin?.changeExactNotificationSetting) return 'unknown';
  try {
    const res = await plugin.changeExactNotificationSetting();
    if (res?.exact_alarm === 'granted') return 'granted';
    if (res?.exact_alarm === 'denied') return 'denied';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export async function sendTestNativeAlarmNotification(delaySeconds = 2): Promise<{
  ok: boolean;
  message: string;
}> {
  const plugin = getLocalNotificationsPlugin();
  if (!isCapacitorNative() || !plugin) {
    return { ok: false, message: 'Native Android notifications are not available here.' };
  }
  const granted = await ensureNativeNotificationSetup(true);
  if (!granted) {
    return { ok: false, message: 'Allow notification permission first to test Android alarms.' };
  }

  try {
    try {
      await plugin.cancel({ notifications: [{ id: TEST_NOTIFICATION_ID }] });
    } catch {
      // Ignore cancel miss
    }
    await plugin.schedule({
      notifications: [
        {
          id: TEST_NOTIFICATION_ID,
          title: 'JARVIS & HANIA Alarm Test',
          body: 'Background task alarms are active! Done and +5m quick actions ready.',
          sound: ALARM_RAW_SOUND,
          channelId: ALARM_CHANNEL_ID,
          actionTypeId: ALARM_ACTION_TYPE_ID,
          schedule: {
            at: new Date(Date.now() + Math.max(800, delaySeconds * 1000)),
            allowWhileIdle: true,
          },
          extra: {
            kind: 'jarvis_task_alarm_test',
          },
        },
      ],
    });
    return {
      ok: true,
      message: `Android test alarm scheduled (${delaySeconds}s) — works even if you lock or close the app.`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Failed to schedule Android test notification.',
    };
  }
}

function getPendingTriggerMs(record: PendingNotificationRecord): number {
  const raw = record.schedule?.at;
  if (!raw) return 0;
  const ms = raw instanceof Date ? raw.getTime() : new Date(raw).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

export function syncNativeTaskAlarms(
  conversations: Conversation[],
  notificationsEnabled: boolean,
): Promise<void> {
  if (!isCapacitorNative()) return Promise.resolve();

  const snapshot = buildNativeAlarmScheduleSpecs(conversations, notificationsEnabled);

  syncChain = syncChain
    .then(async () => {
      const plugin = getLocalNotificationsPlugin();
      if (!plugin) return;

      const hasPermission = await ensureNativeNotificationSetup(snapshot.length > 0);
      if (!hasPermission) return;

      let pendingList: PendingNotificationRecord[] = [];
      try {
        const res = await plugin.getPending();
        pendingList = Array.isArray(res?.notifications) ? res.notifications : [];
      } catch {
        pendingList = [];
      }

      const desiredMap = new Map<number, NativeAlarmSpec>();
      for (const spec of snapshot) {
        desiredMap.set(spec.id, spec);
      }

      const managedPending = pendingList.filter(
        (n) =>
          typeof n.id === 'number' &&
          n.id !== TEST_NOTIFICATION_ID &&
          (n.extra?.kind === 'jarvis_task_alarm' || (n.id >= 1000 && n.id <= 2147483000)),
      );

      const toCancel: Array<{ id: number }> = [];
      const upToDateIds = new Set<number>();

      for (const existing of managedPending) {
        const spec = desiredMap.get(existing.id);
        if (!spec) {
          toCancel.push({ id: existing.id });
          continue;
        }
        const existingAtMs = getPendingTriggerMs(existing);
        const sameTime = Math.abs(existingAtMs - spec.atMs) <= 2_000;
        const sameBody = (existing.body || '') === spec.body && (existing.title || '') === spec.title;
        if (sameTime && sameBody) {
          upToDateIds.add(spec.id);
        } else {
          toCancel.push({ id: existing.id });
        }
      }

      if (toCancel.length > 0) {
        try {
          await plugin.cancel({ notifications: toCancel });
        } catch {
          // Continue scheduling desired items
        }
      }

      const toSchedule = snapshot
        .filter((spec) => !upToDateIds.has(spec.id))
        .map<LocalNotificationScheduleInput>((spec) => ({
          id: spec.id,
          title: spec.title,
          body: spec.body,
          sound: ALARM_RAW_SOUND,
          channelId: ALARM_CHANNEL_ID,
          actionTypeId: ALARM_ACTION_TYPE_ID,
          schedule: {
            at: new Date(spec.atMs),
            allowWhileIdle: true,
          },
          extra: {
            kind: 'jarvis_task_alarm',
            convId: spec.convId,
            taskId: spec.taskId,
            repeat: spec.repeat || 'none',
          },
        }));

      if (toSchedule.length > 0) {
        try {
          await plugin.schedule({ notifications: toSchedule });
        } catch {
          // Ignore transient Android scheduling errors
        }
      }
    })
    .catch(() => {
      // Keep queue healthy on unexpected error
    });

  return syncChain;
}

export function subscribeNativeNotificationActions(
  onAction: (payload: {
    action: 'complete' | 'snooze' | 'tap';
    convId: string;
    taskId: string;
    title?: string;
    body?: string;
  }) => void,
  win?: unknown,
  onReceived?: (payload: {
    convId: string;
    taskId: string;
    title?: string;
    body?: string;
    isTest?: boolean;
  }) => void,
): () => void {
  if (win === undefined && !isCapacitorNative()) return () => undefined;
  const plugin = getLocalNotificationsPlugin(win);
  if (!plugin || typeof plugin.addListener !== 'function') return () => undefined;

  let disposed = false;
  const handles: Array<{ remove?: () => Promise<void> | void }> = [];

  const removeSafely = (target: { remove?: () => Promise<void> | void } | null | undefined) => {
    if (!target || typeof target.remove !== 'function') return;
    try {
      const res = target.remove();
      if (res && typeof (res as Promise<unknown>).catch === 'function') {
        void (res as Promise<unknown>).catch(() => undefined);
      }
    } catch {
      // Ignore listener removal errors
    }
  };

  const trackHandle = (maybeHandleOrPromise: unknown) => {
    Promise.resolve(maybeHandleOrPromise)
      .then((listenerHandle) => {
        if (!listenerHandle || typeof listenerHandle !== 'object') return;
        const h = listenerHandle as { remove?: () => Promise<void> | void };
        if (disposed) {
          removeSafely(h);
        } else {
          handles.push(h);
        }
      })
      .catch(() => undefined);
  };

  try {
    trackHandle(
      plugin.addListener('localNotificationActionPerformed', (event) => {
        if (disposed) return;
        const extra = event?.notification?.extra;
        const convId = typeof extra?.convId === 'string' ? extra.convId : '';
        const taskId = typeof extra?.taskId === 'string' ? extra.taskId : '';
        if (!convId || !taskId) return;
        const action =
          event.actionId === 'complete'
            ? 'complete'
            : event.actionId === 'snooze'
              ? 'snooze'
              : 'tap';
        onAction({
          action,
          convId,
          taskId,
          ...(typeof event?.notification?.title === 'string'
            ? { title: event.notification.title }
            : {}),
          ...(typeof event?.notification?.body === 'string'
            ? { body: event.notification.body }
            : {}),
        });
      }),
    );

    if (onReceived) {
      trackHandle(
        plugin.addListener('localNotificationReceived', (event) => {
          if (disposed) return;
          const notif = event?.notification ?? event;
          const extra = notif?.extra;
          const isTest = extra?.kind === 'jarvis_task_alarm_test';
          const convId = typeof extra?.convId === 'string' ? extra.convId : '';
          const taskId = typeof extra?.taskId === 'string' ? extra.taskId : '';
          if (!isTest && (!convId || !taskId)) return;
          onReceived({
            convId,
            taskId,
            title: notif?.title,
            body: notif?.body,
            isTest,
          });
        }),
      );
    }
  } catch {
    // Prevent native bridge differences from crashing the workspace UI
  }

  return () => {
    disposed = true;
    while (handles.length > 0) {
      const h = handles.pop();
      removeSafely(h);
    }
  };
}
