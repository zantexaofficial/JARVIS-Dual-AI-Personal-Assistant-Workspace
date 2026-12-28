import type { TaskRepeat } from '../types.ts';
import { apiUrl, isCapacitorNative } from './appRelease.ts';
import {
  getNativeNotificationStatus,
  requestNativeNotificationPermissions,
  sendTestNativeAlarmNotification,
} from './nativeNotifications.ts';

export type AppSoundId =
  | 'task_created'
  | 'task_done'
  | 'task_reminder'
  | 'memory_saved'
  | 'voice_connect'
  | 'error';

export interface AppSoundMeta {
  id: AppSoundId;
  label: string;
  description: string;
  src: string;
  defaultLoop?: boolean;
}

export const SOUND_CATALOG: Record<AppSoundId, AppSoundMeta> = {
  task_created: {
    id: 'task_created',
    label: 'Task created',
    description: 'Plays when a task or reminder is added.',
    src: '/sounds/task_created.mp3',
  },
  task_done: {
    id: 'task_done',
    label: 'Task completed',
    description: 'Ascending chime when you mark a task done.',
    src: '/sounds/task_done.wav',
  },
  task_reminder: {
    id: 'task_reminder',
    label: 'Task reminder',
    description: 'Ringtone played when a scheduled task is due.',
    src: '/sounds/task_reminder.mp3',
    defaultLoop: true,
  },
  memory_saved: {
    id: 'memory_saved',
    label: 'Memory saved',
    description: 'Soft ping when Jarvis or Hania saves or updates a memory.',
    src: '/sounds/memory_saved.wav',
  },
  voice_connect: {
    id: 'voice_connect',
    label: 'Voice connected',
    description: 'Warm rising tone when Live Voice connects.',
    src: '/sounds/voice_connect.wav',
  },
  error: {
    id: 'error',
    label: 'Error alert',
    description: 'Plays softly when a chat request fails.',
    src: '/sounds/error.mp3',
  },
};

export const SOUND_LIST: AppSoundMeta[] = [
  SOUND_CATALOG.task_created,
  SOUND_CATALOG.task_done,
  SOUND_CATALOG.task_reminder,
  SOUND_CATALOG.memory_saved,
  SOUND_CATALOG.voice_connect,
  SOUND_CATALOG.error,
];

const activeAudio = new Map<AppSoundId, HTMLAudioElement>();
let sharedAudioCtx: AudioContext | null = null;
let alarmFallbackTimer: number | null = null;
let audioUnlockInstalled = false;

export interface PlaySoundOptions {
  enabled?: boolean;
  volume?: number;
  loop?: boolean;
}

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

export function unlockAppAudio(): void {
  const ctx = getSharedAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.01);
  } catch {
    // Ignore autoplay unlock restrictions
  }
}

export function installAudioUnlockListeners(): () => void {
  if (typeof window === 'undefined' || audioUnlockInstalled) return () => undefined;
  audioUnlockInstalled = true;
  const onGesture = () => {
    unlockAppAudio();
  };
  window.addEventListener('pointerdown', onGesture, { passive: true });
  window.addEventListener('touchstart', onGesture, { passive: true });
  window.addEventListener('keydown', onGesture, { passive: true });
  return () => {
    audioUnlockInstalled = false;
    window.removeEventListener('pointerdown', onGesture);
    window.removeEventListener('touchstart', onGesture);
    window.removeEventListener('keydown', onGesture);
  };
}

function playSynthesizedToneBurst(id: AppSoundId, volume: number): void {
  const ctx = getSharedAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
  const now = ctx.currentTime;
  const notes =
    id === 'task_reminder'
      ? [
          { freq: 784, at: 0, dur: 0.16 },
          { freq: 988, at: 0.18, dur: 0.16 },
          { freq: 1175, at: 0.36, dur: 0.24 },
          { freq: 988, at: 0.64, dur: 0.22 },
        ]
      : id === 'task_done'
        ? [
            { freq: 523.25, at: 0, dur: 0.12 },
            { freq: 659.25, at: 0.1, dur: 0.16 },
          ]
        : [{ freq: 660, at: 0, dur: 0.14 }];

  for (const n of notes) {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = id === 'task_reminder' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.at);
      gain.gain.setValueAtTime(0.0001, now + n.at);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.06, volume * 0.28), now + n.at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.at + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.at);
      osc.stop(now + n.at + n.dur + 0.02);
    } catch {
      // Ignore WebAudio node creation failures
    }
  }
}

function stopFallbackAlarmLoop(): void {
  if (alarmFallbackTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(alarmFallbackTimer);
    alarmFallbackTimer = null;
  }
}

export function stopAppSound(id?: AppSoundId): void {
  if (typeof window === 'undefined') return;
  if (!id || id === 'task_reminder') {
    stopFallbackAlarmLoop();
  }
  if (id) {
    const existing = activeAudio.get(id);
    if (existing) {
      try {
        existing.pause();
        existing.currentTime = 0;
      } catch {
        // Ignore media pause failures
      }
      activeAudio.delete(id);
    }
    return;
  }
  for (const key of Array.from(activeAudio.keys())) {
    stopAppSound(key);
  }
}

export function playAppSound(id: AppSoundId, options: PlaySoundOptions = {}): boolean {
  if (typeof window === 'undefined') return false;
  if (options.enabled === false) return false;

  const meta = SOUND_CATALOG[id];
  if (!meta) return false;

  const rawVol = typeof options.volume === 'number' ? options.volume : 0.85;
  const vol = Math.min(1, Math.max(0, rawVol));
  const shouldLoop = options.loop ?? false;

  const triggerSynthFallback = () => {
    playSynthesizedToneBurst(id, vol);
    if (id === 'task_reminder' && shouldLoop && alarmFallbackTimer === null) {
      alarmFallbackTimer = window.setInterval(() => {
        playSynthesizedToneBurst('task_reminder', vol);
      }, 1700);
    }
  };

  if (typeof Audio === 'undefined') {
    triggerSynthFallback();
    return true;
  }

  try {
    stopAppSound(id);
    const audio = new Audio(meta.src);
    audio.volume = vol;
    audio.loop = shouldLoop;

    activeAudio.set(id, audio);
    audio.onended = () => {
      if (!audio.loop && activeAudio.get(id) === audio) {
        activeAudio.delete(id);
      }
    };
    audio.onerror = () => {
      if (activeAudio.get(id) === audio) {
        activeAudio.delete(id);
      }
      triggerSynthFallback();
    };

    const result = audio.play();
    if (result && typeof result.catch === 'function') {
      result.catch(() => {
        if (activeAudio.get(id) === audio) {
          activeAudio.delete(id);
        }
        triggerSynthFallback();
      });
    }
    return true;
  } catch {
    triggerSynthFallback();
    return true;
  }
}

const WORD_NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  ek: 1,
  aik: 1,
  two: 2,
  do: 2,
  three: 3,
  teen: 3,
  four: 4,
  char: 4,
  chaar: 4,
  five: 5,
  paanch: 5,
  panch: 5,
  six: 6,
  che: 6,
  chhe: 6,
  seven: 7,
  saat: 7,
  eight: 8,
  aath: 8,
  nine: 9,
  nau: 9,
  ten: 10,
  das: 10,
  fifteen: 15,
  pandrah: 15,
  twenty: 20,
  bees: 20,
  thirty: 30,
  tees: 30,
};

function parseQty(raw: string | undefined): number {
  if (!raw) return NaN;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned in WORD_NUMBERS) return WORD_NUMBERS[cleaned];
  return Number(cleaned);
}

/**
 * Natural-language reminder time extractor for English and Roman Urdu tasks.
 * Handles:
 *  - "in 30 seconds" / "30 sec baad"
 *  - "in 15 minutes" / "10 min baad" / "ek minute baad" / "5m baad" / "aadha ghanta"
 *  - "in 2 hours" / "2 ghante baad" / "derh ghanta" / "1.5 hours"
 *  - "at 5:30 pm" / "shaam 6 baje" / "subah 7 baje" / "raat 10 baje" / "17:30 pe"
 *  - "tomorrow 9 am" / "kal 10 baje" / "parso 11 baje"
 */
export function parseNaturalReminderTime(text: string, nowMs: number = Date.now()): string | undefined {
  const lower = text.trim().toLowerCase();
  if (!lower) return undefined;

  // 0. Common Roman Urdu fractional hour phrases
  if (/\b(?:aadha|adha|half\s+(?:an\s+)?)\s*(?:ghanta|ghante|hour|hr)\b/i.test(lower)) {
    return new Date(nowMs + 30 * 60_000).toISOString();
  }
  if (/\b(?:derh|dher|1\.5)\s*(?:ghanta|ghante|hours?|hrs?)\b/i.test(lower)) {
    return new Date(nowMs + 90 * 60_000).toISOString();
  }

  // 1. Relative seconds: "in 30 seconds", "30 sec baad"
  const relSecMatch = lower.match(
    /(?:\bin\s+(\d{1,3}|ek|aik|das|bees|tees)\s*(?:sec|secs|second|seconds)\b|\b(\d{1,3}|ek|aik|das|bees|tees)\s*(?:sec|secs|second|seconds)\s*(?:baad|later|mein|me|ke\s+baad)?\b)/i,
  );
  if (relSecMatch) {
    const secs = parseQty(relSecMatch[1] || relSecMatch[2]);
    if (Number.isFinite(secs) && secs >= 5 && secs <= 3600) {
      return new Date(nowMs + secs * 1000).toISOString();
    }
  }

  // 2. Relative minutes: "in 10 min(utes)", "10 min baad", "ek minute baad", "after 5 mins"
  const relMinMatch = lower.match(
    /(?:\b(?:in|after)\s+(\d{1,3}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|ek|aik|do|teen|char|chaar|paanch|panch|das|pandrah|bees|tees)\s*(?:m|min|mins|minute|minutes|mint)\b|\b(\d{1,3}|ek|aik|do|teen|char|chaar|paanch|panch|das|pandrah|bees|tees)\s*(?:m|min|mins|minute|minutes|mint)\s*(?:baad|bad|later|mein|me|k\s+baad|ke\s+baad|se)\b|\b(\d{1,3})\s*(?:mins|minutes|mint)\b)/i,
  );
  if (relMinMatch) {
    const mins = parseQty(relMinMatch[1] || relMinMatch[2] || relMinMatch[3]);
    if (Number.isFinite(mins) && mins >= 1 && mins <= 1440) {
      return new Date(nowMs + mins * 60_000).toISOString();
    }
  }

  // 3. Relative hours: "in 2 hours", "2 ghante baad", "ek ghanta baad", "1.5 hr"
  const relHourMatch = lower.match(
    /(?:\b(?:in|after)\s+(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|ek|aik|do|teen|char|chaar|paanch|panch)\s*(?:h|hr|hrs|hour|hours|ghanta|ghante|ghanton)\b|\b(\d+(?:\.\d+)?|ek|aik|do|teen|char|chaar|paanch|panch)\s*(?:h|hr|hrs|hour|hours|ghanta|ghante|ghanton)\s*(?:baad|bad|later|mein|me|k\s+baad|ke\s+baad)?\b)/i,
  );
  if (relHourMatch) {
    const hrs = parseQty(relHourMatch[1] || relHourMatch[2]);
    if (Number.isFinite(hrs) && hrs >= 0.25 && hrs <= 72) {
      return new Date(nowMs + Math.round(hrs * 3_600_000)).toISOString();
    }
  }

  const isDayAfter = /\b(parso|parson|day after tomorrow)\b/i.test(lower);
  const isTomorrow = !isDayAfter && /\b(tomorrow|kal|tmrw|tmr)\b/i.test(lower);
  const isEveningHint = /\b(shaam|sham|evening|raat|night|afternoon|dopahar|dopeher)\b/i.test(lower);
  const isMorningHint = /\b(subah|suba|morning|fajr)\b/i.test(lower);

  // 4. Explicit clock time with am/pm/baje/o'clock
  const timeMatch = lower.match(
    /(?:\b(?:at|@|pe|par)\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|baje|bje|bjy|o'clock)\b/i,
  );
  if (timeMatch) {
    let hour = Number(timeMatch[1]);
    const minute = timeMatch[2] ? Number(timeMatch[2]) : 0;
    const rawMer = timeMatch[3].toLowerCase().replace(/\./g, '');

    if (!Number.isFinite(hour) || hour < 0 || hour > 23 || !Number.isFinite(minute) || minute > 59) {
      return undefined;
    }

    if (rawMer === 'pm' && hour < 12) hour += 12;
    else if (rawMer === 'am' && hour === 12) hour = 0;
    else if (rawMer === 'baje' || rawMer === 'bje' || rawMer === 'bjy' || rawMer === "o'clock") {
      if (isEveningHint && hour < 12) hour += 12;
      else if (isMorningHint && hour === 12) hour = 0;
      else if (!isMorningHint && hour >= 1 && hour <= 6) hour += 12;
    }

    const target = new Date(nowMs);
    target.setSeconds(0, 0);
    target.setHours(hour, minute, 0, 0);

    if (isDayAfter) {
      target.setDate(target.getDate() + 2);
    } else if (isTomorrow) {
      target.setDate(target.getDate() + 1);
    } else if (target.getTime() <= nowMs) {
      // Smart bump: if ambiguous "8 baje" passed in morning, check evening (8pm); else next day
      if ((rawMer === 'baje' || rawMer === 'bje' || rawMer === 'bjy') && !isMorningHint && hour < 12) {
        target.setHours(hour + 12, minute, 0, 0);
        if (target.getTime() <= nowMs) {
          target.setHours(hour, minute, 0, 0);
          target.setDate(target.getDate() + 1);
        }
      } else {
        target.setDate(target.getDate() + 1);
      }
    }
    return target.toISOString();
  }

  // 5. Bare 24-hour or HH:MM time (e.g. "meeting 17:30 pe", "at 9:45")
  const colonMatch = lower.match(/\b(?:at|@|pe|par)?\s*(\d{1,2}):(\d{2})\b/i);
  if (colonMatch) {
    let hour = Number(colonMatch[1]);
    const minute = Number(colonMatch[2]);
    if (Number.isFinite(hour) && hour >= 0 && hour <= 23 && Number.isFinite(minute) && minute <= 59) {
      if (isEveningHint && hour < 12) hour += 12;
      const target = new Date(nowMs);
      target.setSeconds(0, 0);
      target.setHours(hour, minute, 0, 0);
      if (isDayAfter) target.setDate(target.getDate() + 2);
      else if (isTomorrow) target.setDate(target.getDate() + 1);
      else if (target.getTime() <= nowMs) target.setDate(target.getDate() + 1);
      return target.toISOString();
    }
  }

  return undefined;
}

export function isExplicitReminderIntent(text: string): boolean {
  return /\b(remind\w*|yaad\s*dila\w*|yaad\s*rakh\w*|yaad\s*karwa\w*|yad\s*dila\w*|yad\s*rakh\w*|alarm|alert\s+me|notify\s+me|bata\s+dena)\b/i.test(
    text,
  );
}

export function formatReminderLabel(iso: string | undefined, nowMs: number = Date.now()): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;

  const diffMs = date.getTime() - nowMs;
  if (diffMs <= 0 && diffMs > -60 * 60_000) return 'Due now';
  if (diffMs > 0 && diffMs < 60_000) return 'in <1m';
  if (diffMs >= 60_000 && diffMs < 60 * 60_000) {
    return `in ${Math.round(diffMs / 60_000)}m`;
  }

  const now = new Date(nowMs);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((startTarget - startToday) / 86_400_000);

  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (dayDiff === 0) return `Today, ${timeStr}`;
  if (dayDiff === 1) return `Tomorrow, ${timeStr}`;
  if (dayDiff === -1) return `Yesterday, ${timeStr}`;
  const dateStr = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${dateStr}, ${timeStr}`;
}

export function toDatetimeLocalValue(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function parseReminderRepeat(text: string): TaskRepeat | undefined {
  const lower = text.trim().toLowerCase();
  if (!lower) return undefined;
  if (/\b(weekdays?|mon(?:day)?\s*(?:to|-)\s*fri(?:day)?|working\s*days?)\b/i.test(lower)) {
    return 'weekdays';
  }
  if (/\b(weekly|every\s*week|har\s*hafte|hafte\s*mein|har\s*week)\b/i.test(lower)) {
    return 'weekly';
  }
  if (/\b(daily|every\s*day|everyday|har\s*roz|rozana|roz|rooz|har\s*din)\b/i.test(lower)) {
    return 'daily';
  }
  return undefined;
}

export function formatRepeatBadge(repeat?: TaskRepeat): string | null {
  if (repeat === 'daily') return 'Daily';
  if (repeat === 'weekdays') return 'Weekdays';
  if (repeat === 'weekly') return 'Weekly';
  return null;
}

export function computeNextRepeatDueAt(
  currentDueIso: string | undefined,
  repeat: TaskRepeat | undefined,
  nowMs: number = Date.now(),
): string | undefined {
  if (!repeat || repeat === 'none') return undefined;
  const base = currentDueIso ? new Date(currentDueIso) : new Date(nowMs);
  if (Number.isNaN(base.getTime())) return undefined;

  const next = new Date(base.getTime());
  next.setSeconds(0, 0);

  if (repeat === 'daily') {
    do {
      next.setDate(next.getDate() + 1);
    } while (next.getTime() <= nowMs);
    return next.toISOString();
  }

  if (repeat === 'weekdays') {
    do {
      next.setDate(next.getDate() + 1);
    } while (next.getTime() <= nowMs || next.getDay() === 0 || next.getDay() === 6);
    return next.toISOString();
  }

  if (repeat === 'weekly') {
    do {
      next.setDate(next.getDate() + 7);
    } while (next.getTime() <= nowMs);
    return next.toISOString();
  }

  return undefined;
}

export interface BrowserNotificationMeta {
  convId?: string;
  taskId?: string;
  repeat?: TaskRepeat;
  tag?: string;
}

export async function showBrowserNotification(
  title: string,
  body: string,
  meta?: BrowserNotificationMeta,
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const hasActions = Boolean(meta?.convId && meta?.taskId);
  const opts: NotificationOptions & {
    renotify?: boolean;
    vibrate?: number[];
    actions?: Array<{ action: string; title: string }>;
  } = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: meta?.tag || (meta?.taskId ? `task-reminder-${meta.taskId}` : `task-reminder-${Date.now()}`),
    renotify: true,
    requireInteraction: hasActions,
    vibrate: [220, 100, 220, 100, 320],
    data: {
      url: '/',
      convId: meta?.convId || '',
      taskId: meta?.taskId || '',
      repeat: meta?.repeat || 'none',
    },
    ...(hasActions
      ? {
          actions: [
            { action: 'complete', title: 'Done' },
            { action: 'snooze', title: '+5m' },
          ],
        }
      : {}),
  };

  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(title, opts);
      return true;
    } catch {
      // Fallback to window Notification below
    }
  }

  try {
    new Notification(title, opts);
    return true;
  } catch {
    return false;
  }
}

function urlBase64ToUint8Array(base64String: string): ArrayBuffer {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    output[i] = rawData.charCodeAt(i);
  }
  return output.buffer;
}

export interface PushStatusResult {
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  serverConfigured: boolean;
  subscribed: boolean;
  endpoint?: string;
  nativeAndroid?: boolean;
  exactAlarm?: 'granted' | 'denied' | 'prompt' | 'unknown';
}

export async function getBackgroundPushStatus(): Promise<PushStatusResult> {
  if (isCapacitorNative()) {
    const native = await getNativeNotificationStatus();
    return {
      supported: native.supported,
      permission: native.permission,
      serverConfigured: true,
      subscribed: native.permission === 'granted',
      nativeAndroid: true,
      exactAlarm: native.exactAlarm,
    };
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { supported: false, permission: 'unsupported', serverConfigured: false, subscribed: false };
  }
  const supported = 'serviceWorker' in navigator && 'PushManager' in window;
  let serverConfigured = false;
  try {
    const resp = await fetch(apiUrl('/api/push/public-key'));
    if (resp.ok) {
      const data = (await resp.json()) as { configured?: boolean };
      serverConfigured = data.configured === true;
    }
  } catch {
    serverConfigured = false;
  }

  let subscribed = false;
  let endpoint: string | undefined;
  if (supported) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        subscribed = true;
        endpoint = sub.endpoint;
      }
    } catch {
      subscribed = false;
    }
  }

  return {
    supported,
    permission: Notification.permission,
    serverConfigured,
    subscribed,
    endpoint,
  };
}

export async function subscribeToBackgroundPush(): Promise<{
  ok: boolean;
  mode: 'android-native' | 'web-push' | 'service-worker' | 'denied' | 'unsupported';
  message: string;
}> {
  if (isCapacitorNative()) {
    const res = await requestNativeNotificationPermissions();
    return {
      ok: res.ok,
      mode: res.ok ? 'android-native' : res.permission === 'denied' ? 'denied' : 'unsupported',
      message: res.message,
    };
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { ok: false, mode: 'unsupported', message: 'Notifications are not supported in this browser.' };
  }
  const perm = await requestBrowserNotificationPermission();
  if (perm !== 'granted') {
    return { ok: false, mode: 'denied', message: 'Notification permission was blocked or dismissed.' };
  }

  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return {
      ok: true,
      mode: 'service-worker',
      message: 'Browser alerts enabled for open tabs (Push API not available on this device).',
    };
  }

  try {
    const keyResp = await fetch(apiUrl('/api/push/public-key'));
    if (!keyResp.ok) {
      return {
        ok: true,
        mode: 'service-worker',
        message: 'Background service worker alerts enabled. Add VAPID keys on the server for closed-tab push.',
      };
    }
    const { configured, publicKey } = (await keyResp.json()) as {
      configured?: boolean;
      publicKey?: string;
    };
    if (!configured || !publicKey) {
      return {
        ok: true,
        mode: 'service-worker',
        message: 'Service worker alerts enabled. Configure VAPID keys on Vercel for closed-tab push.',
      };
    }

    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    // Store active subscription locally for immediate test sends
    try {
      window.localStorage.setItem('jv_push_subscription', JSON.stringify(sub.toJSON()));
    } catch {
      // ignore storage quota
    }

    return {
      ok: true,
      mode: 'web-push',
      message: 'Background Web Push is active for closed tabs and lock screen.',
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'service-worker',
      message: err instanceof Error ? err.message : 'Unable to register background push subscription.',
    };
  }
}

export async function sendTestBackgroundNotification(): Promise<{
  ok: boolean;
  via: 'android-native' | 'web-push' | 'service-worker' | 'none';
  message: string;
}> {
  if (isCapacitorNative()) {
    const res = await sendTestNativeAlarmNotification(2);
    return {
      ok: res.ok,
      via: res.ok ? 'android-native' : 'none',
      message: res.message,
    };
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { ok: false, via: 'none', message: 'Notifications are not supported in this browser.' };
  }
  if (Notification.permission !== 'granted') {
    const perm = await requestBrowserNotificationPermission();
    if (perm !== 'granted') {
      return { ok: false, via: 'none', message: 'Allow notifications first to send a test alert.' };
    }
  }

  // Try real Web Push round-trip first if subscribed & server has VAPID keys
  if ('serviceWorker' in navigator && 'PushManager' in window) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        const resp = await fetch(apiUrl('/api/push/send'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subscription: sub.toJSON(),
            title: 'JARVIS & HANIA',
            body: 'Background push notifications are working.',
            url: '/',
          }),
        });
        if (resp.ok) {
          return {
            ok: true,
            via: 'web-push',
            message: 'Test Web Push delivered via push server.',
          };
        }
      }
    } catch {
      // Fall back to Service Worker notification below
    }
  }

  const shown = await showBrowserNotification(
    'JARVIS & HANIA',
    'Background notification test works! Tap to return to workspace.',
    { tag: 'test-notification' },
  );
  if (shown) {
    return {
      ok: true,
      via: 'service-worker',
      message: 'Test notification shown via Service Worker.',
    };
  }
  return {
    ok: false,
    via: 'none',
    message: 'Could not display a browser notification in this iframe/browser.',
  };
}

export async function syncPendingRemindersToPushServer(
  tasks: Array<{ taskId: string; convId: string; text: string; dueAt: string; repeat?: string }>,
): Promise<boolean> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return false;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    let subJson: unknown = null;
    if (sub) {
      subJson = sub.toJSON();
    } else {
      const stored = window.localStorage.getItem('jv_push_subscription');
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (parsed?.endpoint) subJson = parsed;
        } catch {}
      }
    }
    if (!subJson) return false;

    const resp = await fetch(apiUrl('/api/push/sync-reminders'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: subJson,
        tasks,
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

