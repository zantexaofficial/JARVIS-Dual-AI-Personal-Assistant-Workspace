export type AppSoundId = 'task_created' | 'task_reminder' | 'error';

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
  task_reminder: {
    id: 'task_reminder',
    label: 'Task reminder',
    description: 'Ringtone played when a scheduled task is due.',
    src: '/sounds/task_reminder.mp3',
    defaultLoop: true,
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
  SOUND_CATALOG.task_reminder,
  SOUND_CATALOG.error,
];

const activeAudio = new Map<AppSoundId, HTMLAudioElement>();

export interface PlaySoundOptions {
  enabled?: boolean;
  volume?: number;
  loop?: boolean;
}

export function stopAppSound(id?: AppSoundId): void {
  if (typeof window === 'undefined') return;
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
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return false;
  if (options.enabled === false) return false;

  const meta = SOUND_CATALOG[id];
  if (!meta) return false;

  try {
    stopAppSound(id);
    const audio = new Audio(meta.src);
    const rawVol = typeof options.volume === 'number' ? options.volume : 0.85;
    audio.volume = Math.min(1, Math.max(0, rawVol));
    audio.loop = options.loop ?? false;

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
    };

    const result = audio.play();
    if (result && typeof result.catch === 'function') {
      result.catch(() => {
        if (activeAudio.get(id) === audio) {
          activeAudio.delete(id);
        }
      });
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Lightweight natural-language reminder time extractor for English and Roman Urdu tasks.
 * Examples:
 *  - "call client in 15 minutes" / "15 min baad call karni hai"
 *  - "submit report in 2 hours" / "2 ghante baad report bhejni hai"
 *  - "meeting at 5:30 pm" / "shaam 6 baje meeting" / "subah 7 baje walk"
 *  - "tomorrow 9 am call Ali" / "kal 10 baje standup"
 */
export function parseNaturalReminderTime(text: string, nowMs: number = Date.now()): string | undefined {
  const lower = text.trim().toLowerCase();
  if (!lower) return undefined;

  // 1. Relative minutes: "in 10 min(utes)", "10 min baad", "10 mins"
  const relMinMatch = lower.match(
    /(?:\bin\s+(\d{1,3})\s*(?:min|mins|minute|minutes)\b|\b(\d{1,3})\s*(?:min|mins|minute|minutes)\s*(?:baad|later|mein|me)\b)/i,
  );
  if (relMinMatch) {
    const mins = Number(relMinMatch[1] || relMinMatch[2]);
    if (Number.isFinite(mins) && mins >= 1 && mins <= 720) {
      return new Date(nowMs + mins * 60_000).toISOString();
    }
  }

  // 2. Relative hours: "in 2 hours", "2 ghante baad"
  const relHourMatch = lower.match(
    /(?:\bin\s+(\d{1,2})\s*(?:hr|hrs|hour|hours|ghanta|ghante|ghanton)\b|\b(\d{1,2})\s*(?:hr|hrs|hour|hours|ghanta|ghante|ghanton)\s*(?:baad|later|mein|me)\b)/i,
  );
  if (relHourMatch) {
    const hrs = Number(relHourMatch[1] || relHourMatch[2]);
    if (Number.isFinite(hrs) && hrs >= 1 && hrs <= 72) {
      return new Date(nowMs + hrs * 3_600_000).toISOString();
    }
  }

  // 3. Explicit clock time (optional tomorrow/kal & morning/evening hint)
  const isTomorrow = /\b(tomorrow|kal|tmrw)\b/i.test(lower);
  const isEveningHint = /\b(shaam|sham|evening|raat|night|afternoon|dopahar)\b/i.test(lower);
  const isMorningHint = /\b(subah|morning|fajr)\b/i.test(lower);

  const timeMatch = lower.match(
    /(?:\b(?:at|@)\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje)\b/i,
  );
  if (timeMatch) {
    let hour = Number(timeMatch[1]);
    const minute = timeMatch[2] ? Number(timeMatch[2]) : 0;
    const meridiem = timeMatch[3].toLowerCase();

    if (!Number.isFinite(hour) || hour < 0 || hour > 23 || !Number.isFinite(minute) || minute > 59) {
      return undefined;
    }

    if (meridiem === 'pm' && hour < 12) hour += 12;
    else if (meridiem === 'am' && hour === 12) hour = 0;
    else if (meridiem === 'baje') {
      if (isEveningHint && hour < 12) hour += 12;
      else if (isMorningHint && hour === 12) hour = 0;
      else if (!isMorningHint && hour >= 1 && hour <= 6) hour += 12;
    }

    const target = new Date(nowMs);
    target.setSeconds(0, 0);
    target.setHours(hour, minute, 0, 0);

    if (isTomorrow) {
      target.setDate(target.getDate() + 1);
    } else if (target.getTime() <= nowMs) {
      // If time already passed today, schedule for tomorrow
      target.setDate(target.getDate() + 1);
    }
    return target.toISOString();
  }

  return undefined;
}

export function formatReminderLabel(iso: string | undefined, nowMs: number = Date.now()): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;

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

export function showBrowserNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: `task-reminder-${Date.now()}`,
    });
  } catch {
    // Ignore browser restrictions inside iframes
  }
}
