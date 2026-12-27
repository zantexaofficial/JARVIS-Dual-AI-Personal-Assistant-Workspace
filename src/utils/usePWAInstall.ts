import { useEffect, useState } from 'react';
import { isCapacitorNative } from './appRelease.ts';

export type PwaDisplayMode =
  | 'fullscreen'
  | 'standalone'
  | 'minimal-ui'
  | 'window-controls-overlay'
  | 'browser';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function detectPwaDisplayMode(
  matchMediaFn?: ((query: string) => { matches: boolean }) | null,
  navigatorStandalone?: boolean,
): PwaDisplayMode {
  if (navigatorStandalone === true) {
    return 'standalone';
  }
  if (!matchMediaFn) {
    return 'browser';
  }
  if (matchMediaFn('(display-mode: fullscreen)').matches) {
    return 'fullscreen';
  }
  if (matchMediaFn('(display-mode: window-controls-overlay)').matches) {
    return 'window-controls-overlay';
  }
  if (matchMediaFn('(display-mode: standalone)').matches) {
    return 'standalone';
  }
  if (matchMediaFn('(display-mode: minimal-ui)').matches) {
    return 'minimal-ui';
  }
  return 'browser';
}

export function isInstalledPwaDisplayMode(mode: PwaDisplayMode): boolean {
  return mode !== 'browser';
}

export function isAppInstalledShell(
  mode: PwaDisplayMode,
  acceptedInstall: boolean,
  capacitorNative: boolean,
): boolean {
  return acceptedInstall || capacitorNative || isInstalledPwaDisplayMode(mode);
}

export function resolvePwaThemeColor(options: {
  isAuthenticatedShell: boolean;
  isVoiceDark: boolean;
  effectiveAssistant: 'jarvis' | 'hania';
  effectiveTheme: 'light' | 'dark';
}): string {
  if (!options.isAuthenticatedShell) {
    return '#070709';
  }
  if (options.isVoiceDark) {
    return options.effectiveAssistant === 'hania' ? '#060305' : '#030202';
  }
  return options.effectiveTheme === 'dark' ? '#130D09' : '#F3EFEA';
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [displayMode, setDisplayMode] = useState<PwaDisplayMode>('browser');
  const [acceptedInstall, setAcceptedInstall] = useState(false);
  const [isNativeApp, setIsNativeApp] = useState<boolean>(() => isCapacitorNative());
  const [isIOS, setIsIOS] = useState(false);

  const isInstalled = isAppInstalledShell(displayMode, acceptedInstall, isNativeApp);
  const isFullscreenPwa =
    isNativeApp || displayMode === 'fullscreen' || displayMode === 'standalone';

  useEffect(() => {
    const readMode = (): PwaDisplayMode =>
      detectPwaDisplayMode(
        typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : null,
        (window.navigator as unknown as { standalone?: boolean }).standalone === true,
      );

    const syncMode = () => {
      const next = readMode();
      const native = isCapacitorNative();
      setDisplayMode(next);
      setIsNativeApp(native);
      const installed = native || isInstalledPwaDisplayMode(next);
      document.documentElement.classList.toggle('pwa-installed', installed);
      document.documentElement.classList.toggle(
        'pwa-fullscreen',
        native || next === 'fullscreen' || next === 'standalone',
      );
    };

    syncMode();

    const userAgent = window.navigator.userAgent.toLowerCase();
    const isIOSDevice =
      /iphone|ipad|ipod/.test(userAgent) ||
      (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
    setIsIOS(isIOSDevice);

    const queries = [
      '(display-mode: fullscreen)',
      '(display-mode: standalone)',
      '(display-mode: minimal-ui)',
      '(display-mode: window-controls-overlay)',
    ]
      .map((q) => (typeof window.matchMedia === 'function' ? window.matchMedia(q) : null))
      .filter((mq): mq is MediaQueryList => mq !== null);

    queries.forEach((mq) => mq.addEventListener?.('change', syncMode));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setAcceptedInstall(true);
      setDeferredPrompt(null);
      syncMode();
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      queries.forEach((mq) => mq.removeEventListener?.('change', syncMode));
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setAcceptedInstall(true);
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      setDeferredPrompt(null);
    }
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    displayMode,
    isFullscreenPwa,
    install,
  };
}
