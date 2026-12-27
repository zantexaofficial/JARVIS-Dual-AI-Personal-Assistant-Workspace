export const APP_VERSION = '1.0.2';
export const DEFAULT_PRODUCTION_URL = 'https://jarvis-dual-ai.vercel.app';

export interface AppReleaseInfo {
  version: string;
  versionCode: number;
  minSupportedVersion?: string;
  releaseNotes?: string;
  apkUrl?: string;
  publishedAt?: string;
}

/**
 * Returns the configured backend base URL (e.g. https://jarvis-dual-ai.vercel.app)
 * for Capacitor native Android builds, or '' for same-origin web/PWA requests.
 */
export function getApiBaseUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
      : undefined;
  const cleaned = (raw || '').trim().replace(/\/+$/, '');
  if (cleaned) return cleaned;
  return isCapacitorNative() ? DEFAULT_PRODUCTION_URL : '';
}

/**
 * Resolves an API path like '/api/chat' against VITE_API_BASE_URL when running
 * inside a native Android APK wrapper, keeping relative URLs on same-origin web.
 */
export function apiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${cleanPath}` : cleanPath;
}

/**
 * Optional direct APK download URL configured via environment variable.
 */
export function getConfiguredApkUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_ANDROID_APK_URL as string | undefined)
      : undefined;
  return (raw || '').trim();
}

/**
 * Detects whether the app is running inside a Capacitor native shell.
 */
export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return typeof cap?.isNativePlatform === 'function' ? cap.isNativePlatform() : false;
}

/**
 * Compares two semver strings (e.g. "1.0.0" vs "1.2.0").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((part) => {
        const n = Number.parseInt(part, 10);
        return Number.isFinite(n) && n >= 0 ? n : 0;
      });
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

export function isUpdateAvailable(
  remote: AppReleaseInfo | null | undefined,
  currentVersion: string = APP_VERSION,
): boolean {
  if (!remote || typeof remote.version !== 'string' || !remote.version.trim()) {
    return false;
  }
  return compareSemver(remote.version, currentVersion) > 0;
}

export function isForceUpdateRequired(
  remote: AppReleaseInfo | null | undefined,
  currentVersion: string = APP_VERSION,
): boolean {
  if (!remote || typeof remote.minSupportedVersion !== 'string' || !remote.minSupportedVersion.trim()) {
    return false;
  }
  return compareSemver(remote.minSupportedVersion, currentVersion) > 0;
}

export function sanitizeDownloadUrl(raw: string | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function resolveEffectiveApkUrl(remote?: AppReleaseInfo | null): string {
  return sanitizeDownloadUrl(remote?.apkUrl) || sanitizeDownloadUrl(getConfiguredApkUrl());
}

export const DISMISSED_UPDATE_KEY = 'jarvis_dismissed_update_version';

export async function fetchLatestAppRelease(): Promise<AppReleaseInfo | null> {
  const base = getApiBaseUrl();
  const staticManifestUrl = base ? `${base}/app-version.json` : '/app-version.json';
  const endpoints = [apiUrl('/api/app-version'), staticManifestUrl];
  for (const url of endpoints) {
    try {
      const resp = await fetch(url, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!resp.ok) continue;
      const data = (await resp.json()) as Partial<AppReleaseInfo>;
      if (typeof data.version === 'string' && data.version.trim()) {
        return {
          version: data.version.trim(),
          versionCode: Number.isFinite(Number(data.versionCode)) ? Number(data.versionCode) : 1,
          minSupportedVersion:
            typeof data.minSupportedVersion === 'string' ? data.minSupportedVersion.trim() : undefined,
          releaseNotes: typeof data.releaseNotes === 'string' ? data.releaseNotes.trim() : undefined,
          apkUrl: sanitizeDownloadUrl(data.apkUrl),
          publishedAt: typeof data.publishedAt === 'string' ? data.publishedAt : undefined,
        };
      }
    } catch {
      // Try next endpoint
    }
  }
  return null;
}
