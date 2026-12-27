import React, { useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { Download, Loader2 } from 'lucide-react';
import { auth, googleProvider } from '../firebase.ts';
import {
  base64WavToObjectUrl,
  buildTtsCacheKey,
  buildVoicePreviewSequence,
  fetchPreviewTtsAudio,
  preloadVoicePreviewTurns,
  type FetchPreviewTtsResult,
  type VoicePreviewTurn,
} from '../utils/voicePreview.ts';
import { usePWAInstall } from '../utils/usePWAInstall.ts';
import { isCapacitorNative } from '../utils/appRelease.ts';
import {
  mapNativeGoogleError,
  signInWithNativeGoogle,
  signOutNativeGoogle,
} from '../utils/nativeGoogleAuth.ts';
import { AppDownloadModal } from './AppDownloadModal.tsx';
import { LandingCyberScene, type CyberPersonaMode } from './LandingCyberScene.tsx';

interface AuthViewProps {
  unverifiedUser: User | null;
  onVerificationComplete: () => Promise<void>;
}

type ViewName = 'landing' | 'signin' | 'signup' | 'forgot' | 'verify';
type WorkflowKey = 'voice' | 'code' | 'tasks' | 'memory';

const WORKFLOWS_DATA: Record<
  WorkflowKey,
  {
    prompt: string;
    badge: string;
    badgeClass: string;
    response: string;
  }
> = {
  voice: {
    prompt: '“Hania, kal subah client presentation ki English + Roman Urdu summary ready kar do.”',
    badge: 'HANIA',
    badgeClass:
      'px-2.5 py-1 rounded-lg bg-hania/20 text-hania text-[11px] font-semibold shrink-0',
    response:
      'Done! I’ve drafted a crisp bilingual executive summary, structured the talking points, and synced the notes to your mobile workspace for tomorrow morning.',
  },
  code: {
    prompt: '“Jarvis, build a responsive landing layout and preview it in the IDE workspace.”',
    badge: 'JARVIS',
    badgeClass:
      'px-2.5 py-1 rounded-lg bg-jarvis/20 text-jarvis text-[11px] font-semibold shrink-0',
    response:
      'Created the HTML/CSS structure, applied clean typography and responsive grids, and opened the live preview pane inside your IDE workspace.',
  },
  tasks: {
    prompt: '“Remind me at 4 PM to review the Khairpur university automation proposal.”',
    badge: 'JARVIS',
    badgeClass:
      'px-2.5 py-1 rounded-lg bg-jarvis/20 text-jarvis text-[11px] font-semibold shrink-0',
    response:
      'Reminder scheduled for 4:00 PM PKT with smart push alert enabled across your desktop and mobile devices.',
  },
  memory: {
    prompt: '“Ye project detail bhool jao — sirf final Zantexa brand guidelines yaad rakho.”',
    badge: 'HANIA',
    badgeClass:
      'px-2.5 py-1 rounded-lg bg-hania/20 text-hania text-[11px] font-semibold shrink-0',
    response:
      'Cleared! That temporary detail has been erased from your private Zantexa cloud memory. Only your final brand guidelines remain saved.',
  },
};


function readInitialView(): ViewName {
  if (typeof window === 'undefined') return 'landing';
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  if (hash === 'signin' || hash === 'signup' || hash === 'forgot' || hash === 'verify') {
    return hash;
  }
  return 'landing';
}

function mapAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by the browser. Please allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return isCapacitorNative()
        ? 'Google Sign-In is blocked inside the Android APK WebView (unauthorized domain). Please sign in using Email & Password below, or open jarvis-dual-ai.vercel.app in Chrome.'
        : 'This domain is not authorized in Firebase Authentication yet. Add it under Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/operation-not-supported-in-this-environment':
      return 'Google popup sign-in is not supported in this app window. Please use Email & Password sign-in instead.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase. Please check your internet connection and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled yet. Please use Continue with Google.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment before trying again.';
    default:
      return err instanceof Error && err.message
        ? err.message.replace(/^Firebase:\s*/i, '').slice(0, 180)
        : 'Unable to complete authentication right now.';
  }
}

export const AuthView: React.FC<AuthViewProps> = ({
  unverifiedUser,
  onVerificationComplete,
}) => {
  const [activeView, setActiveView] = useState<ViewName>(readInitialView);
  const [persona, setPersona] = useState<CyberPersonaMode>('both');
  const [resetSignal, setResetSignal] = useState(0);
  const [statusOverride, setStatusOverride] = useState<string | null>(null);
  const [workflowKey, setWorkflowKey] = useState<WorkflowKey>('voice');

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const { isInstallable, isInstalled, isIOS, install: installPwa } = usePWAInstall();
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [fullScreen3D, setFullScreen3D] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [scrollPercent, setScrollPercent] = useState(0);

  const [voicePreviewActive, setVoicePreviewActive] = useState(false);
  const voicePreviewRunRef = useRef(0);
  const voiceAbortRef = useRef<AbortController | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsCacheRef = useRef<Map<string, string>>(new Map());
  const ttsInFlightRef = useRef<Map<string, Promise<FetchPreviewTtsResult>>>(new Map());
  const objectUrlCacheRef = useRef<Map<string, string>>(new Map());

  const [audioOn, setAudioOn] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const ambientOscRef = useRef<OscillatorNode | null>(null);
  const ambientGainRef = useRef<GainNode | null>(null);

  const cmdInputRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Auth states
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'google' | 'email' | 'verify' | 'resend' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [verifyMessage, setVerifyMessage] = useState(
    'We sent a verification link to your email address. Please confirm to enter your workspace.',
  );

  const effectiveView: ViewName = unverifiedUser ? 'verify' : activeView;

  const updatePersona = (mode: CyberPersonaMode) => {
    setPersona(mode);
    setStatusOverride(null);
    if (ambientOscRef.current && audioCtxRef.current) {
      const freq = mode === 'jarvis' ? 110 : mode === 'hania' ? 164.81 : 130.81;
      ambientOscRef.current.frequency.setTargetAtTime(
        freq,
        audioCtxRef.current.currentTime,
        0.35,
      );
    }
  };

  const cyclePersona = () => {
    const order: CyberPersonaMode[] = ['both', 'jarvis', 'hania'];
    updatePersona(order[(order.indexOf(persona) + 1) % order.length]);
  };

  const reset3DView = () => {
    setResetSignal((n) => n + 1);
    updatePersona('both');
  };

  const showView = (name: ViewName, updateHash = true) => {
    if (name !== 'landing' && voicePreviewActive) {
      stopVoicePreview();
    }
    setActiveView(name);
    setErrorMsg(null);
    if (updateHash && typeof window !== 'undefined') {
      const targetHash = name === 'landing' ? '#top' : `#${name}`;
      if (window.location.hash !== targetHash) {
        try {
          window.history.pushState(null, '', targetHash);
        } catch {
          // ignore
        }
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleFullScreen3D = (enable: boolean) => {
    setFullScreen3D(enable);
    if (enable) {
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } else if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  };

  const stopVoicePreview = () => {
    voicePreviewRunRef.current += 1;
    voiceAbortRef.current?.abort();
    voiceAbortRef.current = null;

    if (previewAudioRef.current) {
      try {
        previewAudioRef.current.onended = null;
        previewAudioRef.current.onerror = null;
        previewAudioRef.current.pause();
        previewAudioRef.current.removeAttribute('src');
        previewAudioRef.current.load();
      } catch {
        // ignore audio reset error
      }
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setVoicePreviewActive(false);
    setStatusOverride(null);
    setPersona('both');
  };

  const playBrowserSpeechFallback = (turn: VoicePreviewTurn, runId: number): Promise<void> =>
    new Promise((resolve) => {
      if (
        voicePreviewRunRef.current !== runId ||
        typeof window === 'undefined' ||
        !('speechSynthesis' in window)
      ) {
        resolve();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(turn.spokenText);
        utter.lang = 'en-US';
        utter.rate = 1.0;
        utter.pitch = turn.fallbackPitch;
        const voices = window.speechSynthesis.getVoices();
        if (voices.length > 0) {
          const pattern =
            turn.assistantId === 'hania'
              ? /female|samantha|victoria|karen|zira|aria|jenny|libby|google uk english female/i
              : /male|daniel|alex|david|mark|guy|ryan|google uk english male/i;
          const matched = voices.find((v) => pattern.test(v.name));
          if (matched) utter.voice = matched;
        }
        utter.onend = () => resolve();
        utter.onerror = () => resolve();
        window.speechSynthesis.speak(utter);
      } catch {
        resolve();
      }
    });

  const playWavBase64 = (
    audioBase64: string,
    turn: VoicePreviewTurn,
    runId: number,
  ): Promise<boolean> =>
    new Promise((resolve) => {
      if (voicePreviewRunRef.current !== runId) {
        resolve(true);
        return;
      }
      const audio = previewAudioRef.current || new Audio();
      previewAudioRef.current = audio;

      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        audio.onended = null;
        audio.onerror = null;
        resolve(ok);
      };

      audio.onended = () => finish(true);
      audio.onerror = () => finish(false);
      const cacheKey = buildTtsCacheKey(turn.assistantId, turn.voice, turn.spokenText);
      let audioUrl = objectUrlCacheRef.current.get(cacheKey);
      if (!audioUrl) {
        audioUrl = base64WavToObjectUrl(audioBase64);
        objectUrlCacheRef.current.set(cacheKey, audioUrl);
      }
      audio.src = audioUrl;
      audio.playbackRate = 1.0;
      audio.volume = 1.0;

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => finish(false));
      }
      window.setTimeout(() => {
        if (!settled && (voicePreviewRunRef.current !== runId || audio.paused)) {
          finish(false);
        }
      }, 22_000);
    });

  const toggleVoicePreview = () => {
    if (voicePreviewActive) {
      stopVoicePreview();
      return;
    }

    // Unlock persistent HTMLAudioElement synchronously on user tap for mobile browsers
    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
    }
    try {
      previewAudioRef.current.muted = true;
      previewAudioRef.current.src =
        'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
      void previewAudioRef.current.play().catch(() => {});
      previewAudioRef.current.pause();
      previewAudioRef.current.muted = false;
    } catch {
      // ignore unlock error
    }

    const runId = voicePreviewRunRef.current + 1;
    voicePreviewRunRef.current = runId;
    const controller = new AbortController();
    voiceAbortRef.current = controller;

    const sequence = buildVoicePreviewSequence(persona);
    const firstKey = buildTtsCacheKey(
      sequence[0].assistantId,
      sequence[0].voice,
      sequence[0].spokenText,
    );
    const alreadyCached = ttsCacheRef.current.has(firstKey);
    setVoicePreviewActive(true);
    setStatusOverride(
      alreadyCached
        ? sequence[0].captionText
        : `Loading ${sequence[0].assistantId === 'hania' ? 'HANIA' : 'JARVIS'} voice…`,
    );

    void (async () => {
      try {
        for (let i = 0; i < sequence.length; i += 1) {
          if (voicePreviewRunRef.current !== runId || controller.signal.aborted) return;
          const turn = sequence[i];

          // Fetch (or reuse already-preloaded / in-flight) neural TTS audio
          const res = await fetchPreviewTtsAudio({
            turn,
            cache: ttsCacheRef.current,
            inFlight: ttsInFlightRef.current,
            signal: controller.signal,
          });

          if (voicePreviewRunRef.current !== runId || controller.signal.aborted) return;

          // Ensure remaining turns are warmed in background immediately
          const nextTurn = sequence[i + 1];
          if (nextTurn) {
            void fetchPreviewTtsAudio({
              turn: nextTurn,
              cache: ttsCacheRef.current,
              inFlight: ttsInFlightRef.current,
            }).catch(() => {});
          }

          setPersona(turn.focusMode);
          setStatusOverride(turn.captionText);

          if (res.audioBase64) {
            const played = await playWavBase64(res.audioBase64, turn, runId);
            if (!played && voicePreviewRunRef.current === runId) {
              await playBrowserSpeechFallback(turn, runId);
            }
          } else {
            await playBrowserSpeechFallback(turn, runId);
          }

          if (i < sequence.length - 1 && voicePreviewRunRef.current === runId) {
            await new Promise((r) => window.setTimeout(r, 220));
          }
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      } finally {
        if (voicePreviewRunRef.current === runId) {
          stopVoicePreview();
        }
      }
    })();
  };

  const toggleAmbientAudio = () => {
    if (!audioOn) {
      try {
        if (!audioCtxRef.current) {
          const AC =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ctx = new AC();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = persona === 'jarvis' ? 110 : persona === 'hania' ? 164.81 : 130.81;
          gain.gain.value = 0.001;
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          audioCtxRef.current = ctx;
          ambientOscRef.current = osc;
          ambientGainRef.current = gain;
        }
        if (audioCtxRef.current.state === 'suspended') {
          void audioCtxRef.current.resume();
        }
        if (ambientGainRef.current) {
          ambientGainRef.current.gain.setTargetAtTime(
            0.025,
            audioCtxRef.current.currentTime,
            0.4,
          );
        }
        setAudioOn(true);
      } catch {
        // ignore audio context block
      }
    } else {
      if (ambientGainRef.current && audioCtxRef.current) {
        ambientGainRef.current.gain.setTargetAtTime(
          0.0001,
          audioCtxRef.current.currentTime,
          0.3,
        );
      }
      setAudioOn(false);
    }
  };

  // Hash navigation + keyboard shortcuts + scroll progress
  useEffect(() => {
    const syncViewFromHash = () => {
      const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
      if (hash === 'signin' || hash === 'signup' || hash === 'forgot' || hash === 'verify') {
        setActiveView(hash);
      } else {
        setActiveView('landing');
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((prev) => {
          const next = !prev;
          if (next) {
            setCmdQuery('');
            setTimeout(() => cmdInputRef.current?.focus(), 50);
          }
          return next;
        });
        return;
      }
      if (e.key === 'Escape') {
        if (cmdOpen) {
          setCmdOpen(false);
          return;
        }
        if (fullScreen3D) {
          toggleFullScreen3D(false);
        }
      }
    };

    const onScroll = () => {
      const maxScroll = Math.max(1, document.body.scrollHeight - window.innerHeight);
      const pct = Math.min(100, Math.max(0, (window.scrollY / maxScroll) * 100));
      setScrollPercent(pct);
      setShowBackToTop(window.scrollY >= 480);
    };

    window.addEventListener('hashchange', syncViewFromHash);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('hashchange', syncViewFromHash);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll);
    };
  }, [cmdOpen, fullScreen3D]);

  // Scroll-reveal & 3D tilt effect on Bento Cards
  useEffect(() => {
    if (effectiveView !== 'landing' || !rootRef.current) return;
    const scope = rootRef.current;
    const targets = Array.from(
      scope.querySelectorAll(
        '#capabilities .interactive-card, #ecosystem .interactive-card, #workflows .interactive-card, #about-zantexa .interactive-card',
      ),
    ) as HTMLElement[];

    targets.forEach((el) => el.classList.add('reveal-on-scroll'));

    let observer: IntersectionObserver | null = null;
    if (!('IntersectionObserver' in window)) {
      targets.forEach((el) => el.classList.add('revealed'));
    } else {
      observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('revealed');
              observer?.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.12 },
      );
      targets.forEach((el) => observer?.observe(el));
    }

    const tiltCards = Array.from(scope.querySelectorAll('.tilt-card')) as HTMLElement[];
    const listeners: Array<{
      card: HTMLElement;
      move: (e: MouseEvent) => void;
      leave: () => void;
    }> = [];

    tiltCards.forEach((card) => {
      const move = (e: MouseEvent) => {
        const rect = card.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const rX = ((y - rect.height / 2) / (rect.height / 2)) * -5;
        const rY = ((x - rect.width / 2) / (rect.width / 2)) * 5;
        card.style.transform = `perspective(900px) rotateX(${rX}deg) rotateY(${rY}deg) translateY(-4px)`;
      };
      const leave = () => {
        card.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg) translateY(0px)';
      };
      card.addEventListener('mousemove', move);
      card.addEventListener('mouseleave', leave);
      listeners.push({ card, move, leave });
    });

    return () => {
      observer?.disconnect();
      listeners.forEach(({ card, move, leave }) => {
        card.removeEventListener('mousemove', move);
        card.removeEventListener('mouseleave', leave);
      });
    };
  }, [effectiveView]);

  // Silently preload real Hania & Jarvis voice preview clips on landing mount
  useEffect(() => {
    if (effectiveView !== 'landing') return;
    const timer = window.setTimeout(() => {
      void preloadVoicePreviewTurns({
        cache: ttsCacheRef.current,
        inFlight: ttsInFlightRef.current,
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [effectiveView]);

  // Cleanup voice/audio on unmount
  useEffect(() => {
    return () => {
      voicePreviewRunRef.current += 1;
      voiceAbortRef.current?.abort();
      if (previewAudioRef.current) {
        try {
          previewAudioRef.current.pause();
          previewAudioRef.current.removeAttribute('src');
        } catch {
          // ignore
        }
      }
      objectUrlCacheRef.current.forEach((url) => {
        if (url.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(url);
          } catch {
            // ignore
          }
        }
      });
      objectUrlCacheRef.current.clear();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  // Firebase Auth Handlers
  const handleGoogleAuth = async () => {
    setErrorMsg(null);
    setResendNotice(null);
    setBusy('google');
    try {
      if (isCapacitorNative()) {
        await signInWithNativeGoogle();
      } else {
        await signInWithPopup(auth, googleProvider);
      }
    } catch (err) {
      setErrorMsg(isCapacitorNative() ? mapNativeGoogleError(err) : mapAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  const handleAuthSubmit = async (
    e: React.FormEvent,
    type: 'signin' | 'signup' | 'forgot',
  ) => {
    e.preventDefault();
    setErrorMsg(null);
    setResendNotice(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMsg('Please enter your email address.');
      return;
    }

    setBusy('email');
    try {
      if (type === 'forgot') {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setVerifyMessage(`A password reset link has been sent to ${trimmedEmail}.`);
        showView('verify');
      } else if (type === 'signup') {
        if (password.length < 6) {
          setErrorMsg('Password should be at least 6 characters long.');
          return;
        }
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        if (fullName.trim()) {
          await updateProfile(cred.user, { displayName: fullName.trim().slice(0, 80) });
        }
        try {
          await sendEmailVerification(cred.user);
          setResendNotice(`Verification link sent to ${trimmedEmail}. Please also check your Spam / Junk folder.`);
        } catch (verifyErr) {
          setErrorMsg(`Account created, but could not send verification email: ${mapAuthError(verifyErr)}`);
        }
        setVerifyMessage(
          `Your Zantexa account has been created. We sent a verification link to ${trimmedEmail}.`,
        );
      } else {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
      }
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  const handleCheckVerified = async () => {
    if (!unverifiedUser) {
      showView('signin');
      return;
    }
    setErrorMsg(null);
    setResendNotice(null);
    setBusy('verify');
    try {
      await unverifiedUser.reload();
      await unverifiedUser.getIdToken(true);
      if (auth.currentUser?.emailVerified) {
        await onVerificationComplete();
      } else {
        setErrorMsg('Email is not verified yet. Open the verification link from your inbox (check Spam / Junk too), then tap again.');
      }
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  const handleResendVerification = async () => {
    if (!unverifiedUser) return;
    setErrorMsg(null);
    setResendNotice(null);
    setBusy('resend');
    try {
      await sendEmailVerification(unverifiedUser);
      setResendNotice(`Verification email resent to ${unverifiedUser.email}. Check your inbox and Spam / Junk folder.`);
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  // Automatically re-check verification status when returning from Gmail / browser
  useEffect(() => {
    if (effectiveView !== 'verify' || !unverifiedUser) return;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      unverifiedUser
        .reload()
        .then(async () => {
          if (auth.currentUser?.emailVerified) {
            await auth.currentUser.getIdToken(true);
            await onVerificationComplete();
          }
        })
        .catch(() => {
          // User can still tap manually
        });
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [effectiveView, unverifiedUser, onVerificationComplete]);

  const statusText =
    statusOverride ||
    (persona === 'jarvis'
      ? 'JARVIS online — Analytical & Code core focused'
      : persona === 'hania'
        ? 'HANIA online — Voice & Memory core focused'
        : voicePreviewActive
          ? 'Dual Sync active — JARVIS & HANIA orbiting together'
          : 'Drag anywhere or click a core to focus');

  const navLabel =
    persona === 'jarvis' ? 'JARVIS' : persona === 'hania' ? 'HANIA' : 'Dual Sync';

  const navDotClass =
    persona === 'jarvis'
      ? 'w-2 h-2 rounded-full bg-jarvis'
      : persona === 'hania'
        ? 'w-2 h-2 rounded-full bg-hania'
        : 'w-2 h-2 rounded-full bg-gradient-to-r from-jarvis to-hania';

  const activeWorkflow = WORKFLOWS_DATA[workflowKey];

  const commandItems: Array<{
    label: string;
    category: string;
    textClass: string;
    hoverClass: string;
    action: () => void;
  }> = [
    {
      label: 'Switch to Dual Sync Mode',
      category: 'Persona',
      textClass: 'text-zinc-200',
      hoverClass: 'hover:bg-white/10',
      action: () => updatePersona('both'),
    },
    {
      label: 'Activate JARVIS Core',
      category: 'Persona',
      textClass: 'text-jarvis',
      hoverClass: 'hover:bg-jarvis/20',
      action: () => updatePersona('jarvis'),
    },
    {
      label: 'Activate HANIA Core',
      category: 'Persona',
      textClass: 'text-hania',
      hoverClass: 'hover:bg-hania/20',
      action: () => updatePersona('hania'),
    },
    {
      label: 'Enter Full Screen 3D View',
      category: '3D',
      textClass: 'text-zinc-200',
      hoverClass: 'hover:bg-white/10',
      action: () => toggleFullScreen3D(true),
    },
    {
      label: 'Try Voice Preview Demo',
      category: 'Demo',
      textClass: 'text-zinc-200',
      hoverClass: 'hover:bg-white/10',
      action: toggleVoicePreview,
    },
    {
      label: 'Reset 3D Orbit View',
      category: '3D',
      textClass: 'text-zinc-200',
      hoverClass: 'hover:bg-white/10',
      action: reset3DView,
    },
    {
      label: 'Go to Sign In',
      category: 'Auth',
      textClass: 'text-zinc-200',
      hoverClass: 'hover:bg-white/10',
      action: () => showView('signin'),
    },
    {
      label: 'Go to Create Account',
      category: 'Auth',
      textClass: 'text-zinc-200',
      hoverClass: 'hover:bg-white/10',
      action: () => showView('signup'),
    },
    {
      label: 'Jump to Capabilities',
      category: 'Section',
      textClass: 'text-zinc-200',
      hoverClass: 'hover:bg-white/10',
      action: () => {
        showView('landing');
        setTimeout(() => {
          document.getElementById('capabilities')?.scrollIntoView({ behavior: 'smooth' });
        }, 40);
      },
    },
    {
      label: 'Jump to About Zantexa',
      category: 'Section',
      textClass: 'text-zinc-200',
      hoverClass: 'hover:bg-white/10',
      action: () => {
        showView('landing');
        setTimeout(() => {
          document.getElementById('about-zantexa')?.scrollIntoView({ behavior: 'smooth' });
        }, 40);
      },
    },
  ];

  const normalizedQuery = cmdQuery.toLowerCase().trim();
  const filteredCommands = normalizedQuery
    ? commandItems.filter(
        (item) =>
          item.label.toLowerCase().includes(normalizedQuery) ||
          item.category.toLowerCase().includes(normalizedQuery),
      )
    : commandItems;

  return (
    <div
      ref={rootRef}
      className={`landing-cyber-root theme-${persona} min-h-[100dvh] w-full overflow-x-hidden selection:bg-jarvis/30 selection:text-white`}
    >
      {/* Top Scroll Progress Line */}
      <div
        id="scroll-progress-bar"
        aria-hidden="true"
        style={{ width: `${scrollPercent}%` }}
      />

      {/* Full-Screen 3D WebGL Background */}
      <LandingCyberScene
        persona={persona}
        voicePreviewActive={voicePreviewActive}
        resetSignal={resetSignal}
        onPersonaSelect={updatePersona}
      />

      {/* Main UI Overlay */}
      <div className={`content-layer${fullScreen3D ? ' hidden' : ''}`}>
        {/* Floating Top Navigation */}
        <nav className="fixed top-[calc(1rem+env(safe-area-inset-top))] left-1/2 -translate-x-1/2 w-[92%] max-w-5xl z-50">
          <div className="cyber-glass rounded-full px-4 sm:px-5 py-2.5 sm:py-3 flex items-center justify-between gap-2">
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                showView('landing');
                setMobileMenuOpen(false);
              }}
              className="font-display font-bold tracking-widest text-xs sm:text-base flex items-center gap-2 sm:gap-2.5 shrink-0 text-white no-underline"
            >
              <span className="flex -space-x-1.5">
                <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-jarvis shadow-[0_0_10px_#FF8A3D]" />
                <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-hania shadow-[0_0_10px_#E05B88]" />
              </span>
              <span className="whitespace-nowrap">JARVIS &amp; HANIA</span>
            </a>

            <div className="hidden md:flex items-center gap-7 text-xs font-medium tracking-wide text-zinc-400">
              <a
                href="#capabilities"
                onClick={() => {
                  if (effectiveView !== 'landing') showView('landing');
                }}
                className="hover:text-white transition-colors text-zinc-400 no-underline"
              >
                Capabilities
              </a>
              <a
                href="#workflows"
                onClick={() => {
                  if (effectiveView !== 'landing') showView('landing');
                }}
                className="hover:text-white transition-colors text-zinc-400 no-underline"
              >
                Workflows
              </a>
              <a
                href="#about-zantexa"
                onClick={() => {
                  if (effectiveView !== 'landing') showView('landing');
                }}
                className="hover:text-white transition-colors text-zinc-400 no-underline"
              >
                About Zantexa
              </a>
              <button
                type="button"
                onClick={() => showView('signin')}
                className="hover:text-white transition-colors bg-transparent border-0 text-zinc-400 cursor-pointer p-0 text-xs font-medium"
              >
                Sign In
              </button>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => {
                  setCmdOpen(true);
                  setCmdQuery('');
                  setTimeout(() => cmdInputRef.current?.focus(), 50);
                }}
                title="Quick Command (Ctrl+K)"
                className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-medium text-zinc-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-colors cursor-pointer"
              >
                <span>&#8984;K</span>
              </button>
              <button
                type="button"
                onClick={toggleAmbientAudio}
                id="ambient-audio-btn"
                title="Toggle Ambient Sound"
                aria-label="Toggle Ambient Sound"
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-300 hover:text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                {audioOn ? (
                  <svg
                    className="w-3.5 h-3.5 text-jarvis"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z"
                    />
                  </svg>
                ) : (
                  <svg
                    className="w-3.5 h-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z"
                    />
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2"
                    />
                  </svg>
                )}
              </button>
              <button
                type="button"
                onClick={cyclePersona}
                id="nav-persona-btn"
                className="hidden sm:flex px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white/10 hover:bg-white/20 border border-white/15 text-white transition-all items-center gap-2 shrink-0 cursor-pointer"
              >
                <span id="nav-dot" className={navDotClass} />
                <span id="nav-label">{navLabel}</span>
              </button>
              <button
                type="button"
                onClick={() => showView('signup')}
                className="hidden sm:inline-flex px-3.5 py-1.5 rounded-full text-xs font-semibold bg-jarvis text-black border-0 hover:opacity-90 transition-all shrink-0 cursor-pointer"
              >
                Create Account
              </button>
              {/* Mobile Hamburger Button */}
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                id="mobile-menu-btn"
                aria-label="Toggle Menu"
                aria-expanded={mobileMenuOpen}
                className="md:hidden w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                {mobileMenuOpen ? (
                  <svg
                    className="w-4 h-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                ) : (
                  <svg
                    className="w-4 h-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M4 6h16M4 12h16M4 18h16"
                    />
                  </svg>
                )}
              </button>
            </div>
          </div>

          {/* Mobile Dropdown Menu */}
          {mobileMenuOpen && (
            <div
              id="mobile-menu"
              className="md:hidden mt-2 cyber-glass rounded-3xl p-4 space-y-2 border border-white/15"
            >
              <a
                href="#capabilities"
                onClick={() => {
                  if (effectiveView !== 'landing') showView('landing');
                  setMobileMenuOpen(false);
                }}
                className="block px-4 py-2.5 rounded-xl text-sm font-medium text-zinc-200 hover:bg-white/10 transition-colors no-underline"
              >
                Capabilities
              </a>
              <a
                href="#workflows"
                onClick={() => {
                  if (effectiveView !== 'landing') showView('landing');
                  setMobileMenuOpen(false);
                }}
                className="block px-4 py-2.5 rounded-xl text-sm font-medium text-zinc-200 hover:bg-white/10 transition-colors no-underline"
              >
                Workflows
              </a>
              <a
                href="#about-zantexa"
                onClick={() => {
                  if (effectiveView !== 'landing') showView('landing');
                  setMobileMenuOpen(false);
                }}
                className="block px-4 py-2.5 rounded-xl text-sm font-medium text-zinc-200 hover:bg-white/10 transition-colors no-underline"
              >
                About Zantexa
              </a>
              <div className="h-px bg-white/10 my-2" />
              <button
                type="button"
                onClick={() => {
                  cyclePersona();
                  setMobileMenuOpen(false);
                }}
                className="w-full px-4 py-2.5 rounded-xl text-sm font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 flex items-center justify-between transition-colors cursor-pointer"
              >
                <span>Switch Persona Mode</span>
                <span className="text-xs text-jarvis">Cycle</span>
              </button>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    showView('signin');
                    setMobileMenuOpen(false);
                  }}
                  className="w-full py-2.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 border border-white/15 text-white transition-all cursor-pointer"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    showView('signup');
                    setMobileMenuOpen(false);
                  }}
                  className="w-full py-2.5 rounded-xl text-xs font-semibold bg-jarvis text-black border-0 hover:opacity-90 transition-all cursor-pointer"
                >
                  Create Account
                </button>
              </div>
              {!(isInstalled || isCapacitorNative()) && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setDownloadModalOpen(true);
                  }}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 border border-white/15 text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Download size={14} />
                  <span>Download App (Android / PWA)</span>
                </button>
              )}
            </div>
          )}
        </nav>

        {/* LANDING VIEW */}
        {effectiveView === 'landing' && (
          <div id="view-landing">
            {/* HERO SECTION */}
            <section
              id="top"
              className="min-h-[100dvh] flex flex-col items-center justify-center px-4 pt-[calc(6rem+env(safe-area-inset-top))] pb-[calc(4rem+env(safe-area-inset-bottom))] text-center"
            >
              <div className="w-full max-w-4xl min-w-0 mx-auto">
                <div className="inline-flex max-w-full items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/5 border border-white/10 backdrop-blur-md text-xs font-medium text-zinc-300 mb-6">
                  <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="truncate">Dual AI Workspace &bull; Built by Zantexa</span>
                </div>

                <h1 className="font-display text-[34px] min-[400px]:text-5xl sm:text-7xl lg:text-8xl font-bold tracking-tight leading-[1.05] mb-6 text-white break-words">
                  Two Minds.
                  <br />
                  <span className="gradient-text">One Intelligent Workspace.</span>
                </h1>

                <p className="text-base sm:text-xl text-zinc-400 max-w-2xl mx-auto font-light leading-relaxed mb-8">
                  Real-time voice, live IDE workspace, tasks &amp; reminders, and synced personal
                  memory in <span className="text-zinc-200 font-medium">English, Urdu,</span> and{' '}
                  <span className="text-zinc-200 font-medium">Roman Urdu.</span>
                </p>

                {/* Auth CTAs */}
                <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-3 mb-4">
                  <button
                    type="button"
                    onClick={() => showView('signin')}
                    className="w-full sm:w-auto min-h-[44px] px-7 py-3 rounded-full text-sm font-semibold bg-jarvis text-black border-0 shadow-[0_0_25px_rgba(255,138,61,0.35)] hover:opacity-90 transition-all cursor-pointer"
                  >
                    Sign In to Workspace &rarr;
                  </button>
                  <button
                    type="button"
                    onClick={() => showView('signup')}
                    className="w-full sm:w-auto min-h-[44px] px-7 py-3 rounded-full text-sm font-semibold bg-white/10 hover:bg-white/20 border border-white/15 text-white transition-all cursor-pointer"
                  >
                    Create Account
                  </button>
                  {!(isInstalled || isCapacitorNative()) && (
                    <button
                      type="button"
                      onClick={() => setDownloadModalOpen(true)}
                      data-testid="landing-download-app-btn"
                      className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full text-sm font-semibold bg-white/5 hover:bg-white/15 border border-white/20 text-white transition-all cursor-pointer"
                    >
                      <Download size={15} />
                      <span>Download App</span>
                    </button>
                  )}
                </div>

                {/* Interactive Persona Controls */}
                <div className="flex flex-wrap items-center justify-center gap-2.5 mb-7">
                  <button
                    type="button"
                    onClick={() => updatePersona('both')}
                    id="btn-both"
                    className={
                      persona === 'both'
                        ? 'px-5 py-2 rounded-full text-xs font-semibold bg-white text-black border-0 shadow-[0_0_25px_rgba(255,255,255,0.25)] transition-all cursor-pointer whitespace-nowrap'
                        : 'px-5 py-2 rounded-full text-xs font-semibold bg-white/5 hover:bg-white/15 border border-white/15 text-white transition-all cursor-pointer whitespace-nowrap'
                    }
                  >
                    Dual Sync Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePersona('jarvis')}
                    id="btn-jarvis"
                    className={
                      persona === 'jarvis'
                        ? 'px-5 py-2 rounded-full text-xs font-semibold bg-jarvis text-black border-0 shadow-[0_0_25px_rgba(255,138,61,0.5)] transition-all cursor-pointer whitespace-nowrap'
                        : 'px-5 py-2 rounded-full text-xs font-semibold bg-white/5 hover:bg-jarvis/20 border border-white/15 hover:border-jarvis/60 text-white transition-all cursor-pointer whitespace-nowrap'
                    }
                  >
                    Activate JARVIS
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePersona('hania')}
                    id="btn-hania"
                    className={
                      persona === 'hania'
                        ? 'px-5 py-2 rounded-full text-xs font-semibold bg-hania text-white border-0 shadow-[0_0_25px_rgba(224,91,136,0.5)] transition-all cursor-pointer whitespace-nowrap'
                        : 'px-5 py-2 rounded-full text-xs font-semibold bg-white/5 hover:bg-hania/20 border border-white/15 hover:border-hania/60 text-white transition-all cursor-pointer whitespace-nowrap'
                    }
                  >
                    Activate HANIA
                  </button>
                </div>

                {/* Powered by Zantexa Strip */}
                <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-zinc-400 mb-6">
                  <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/5 border border-white/10 backdrop-blur-md">
                    <svg className="w-5 h-4 shrink-0" viewBox="0 0 160 100" fill="none">
                      <path d="M30 20 H130 L90 50 H130 L60 90 L85 55 H30 Z" fill="url(#zGradHero)" />
                      <path d="M45 55 Q95 55 150 30 Q110 50 75 75 Z" fill="#E05B88" />
                      <defs>
                        <linearGradient id="zGradHero" x1="30" y1="20" x2="130" y2="90" gradientUnits="userSpaceOnUse">
                          <stop stopColor="#E2E8F0" />
                          <stop offset="0.5" stopColor="#94A3B8" />
                          <stop offset="1" stopColor="#64748B" />
                        </linearGradient>
                      </defs>
                    </svg>
                    <span className="text-zinc-200 font-medium">Powered by Zantexa</span>
                  </span>
                  <span className="hidden sm:inline">&bull;</span>
                  <span>Where Innovation Meets Technology &middot; Khairpur Mir&apos;s</span>
                  <a
                    href="https://web.facebook.com/profile.php?id=61591248119145"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline text-zinc-400 hover:text-white transition-colors"
                  >
                    Facebook
                  </a>
                  <a
                    href="https://www.linkedin.com/company/zantexa/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline text-zinc-400 hover:text-white transition-colors"
                  >
                    LinkedIn
                  </a>
                </div>

                {/* Live Voice Indicator Bar */}
                <div
                  className={`flex flex-col sm:flex-row items-center justify-between gap-3.5 w-full max-w-xl mx-auto px-4 sm:px-6 py-3 rounded-2xl cyber-glass${
                    voicePreviewActive ? ' voice-active' : ''
                  }`}
                >
                  <div className="flex items-center gap-2.5 w-full sm:w-auto justify-center sm:justify-start">
                    <div className="flex items-center gap-1 h-5 shrink-0">
                      <span className="eq-bar bg-jarvis" />
                      <span className="eq-bar bg-amber-300" />
                      <span className="eq-bar bg-white" />
                      <span className="eq-bar bg-rose-300" />
                      <span className="eq-bar bg-hania" />
                    </div>
                    <span id="status-text" className="text-xs font-medium text-zinc-300 tracking-wide truncate">
                      {statusText}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={toggleVoicePreview}
                      id="voice-preview-btn"
                      className="px-3.5 py-1.5 rounded-full text-xs font-medium bg-hania/20 hover:bg-hania/30 border border-hania/40 text-hania transition-all cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {voicePreviewActive ? 'Stop Preview' : 'Try Voice Preview'}
                    </button>
                    <button
                      type="button"
                      onClick={reset3DView}
                      id="reset-view-btn"
                      className="px-3.5 py-1.5 rounded-full text-xs font-medium bg-white/10 hover:bg-white/20 border border-white/10 text-zinc-200 transition-all cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Reset View
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleFullScreen3D(true)}
                      id="fullscreen-3d-btn"
                      className="px-3.5 py-1.5 rounded-full text-xs font-medium bg-jarvis/20 hover:bg-jarvis/30 border border-jarvis/40 text-jarvis transition-all inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <svg
                        className="w-3.5 h-3.5 shrink-0"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4"
                        />
                      </svg>
                      Full Screen 3D
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* CAPABILITIES BENTO GRID */}
            <section id="capabilities" className="max-w-6xl mx-auto px-4 sm:px-6 py-20">
              <div className="text-center mb-14">
                <span className="text-xs font-semibold tracking-[0.25em] uppercase text-jarvis">
                  Core Architecture
                </span>
                <h2 className="font-display text-3xl sm:text-5xl font-bold mt-2 text-white">
                  Built for Every Workflow
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {/* 1. Dual AI Personas */}
                <div className="interactive-card cyber-glass tilt-card glow-jarvis rounded-3xl p-7">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-jarvis/25 to-hania/25 border border-white/10 flex items-center justify-center mb-5 text-white">
                    <svg
                      className="w-6 h-6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
                      />
                    </svg>
                  </div>
                  <h3 className="font-display text-xl font-semibold mb-2 text-white">
                    01. Dual AI Personas
                  </h3>
                  <p className="text-sm text-zinc-400 leading-relaxed">
                    Switch effortlessly between{' '}
                    <span className="text-jarvis font-medium">JARVIS</span> (technical/code) and{' '}
                    <span className="text-hania font-medium">HANIA</span> (creative/conversational)
                    while sharing context.
                  </p>
                </div>

                {/* 2. 3D Live Voice Orbit */}
                <div className="interactive-card cyber-glass tilt-card glow-jarvis rounded-3xl p-7">
                  <div className="w-12 h-12 rounded-2xl bg-jarvis/20 border border-jarvis/30 flex items-center justify-center mb-5 text-jarvis voice-pulse">
                    <svg
                      className="w-6 h-6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z"
                      />
                    </svg>
                  </div>
                  <h3 className="font-display text-xl font-semibold mb-2 text-white">
                    02. 3D Live Voice Orbit
                  </h3>
                  <p className="text-sm text-zinc-400 leading-relaxed">
                    Hands-free voice conversations in{' '}
                    <span className="text-zinc-200">English, Urdu, and Roman Urdu</span> with
                    real-time animated voice feedback.
                  </p>
                </div>

                {/* 3. Private Cloud Memory */}
                <div className="interactive-card cyber-glass tilt-card glow-hania rounded-3xl p-7">
                  <div className="w-12 h-12 rounded-2xl bg-hania/20 border border-hania/30 flex items-center justify-center mb-5 text-hania">
                    <svg
                      className="w-6 h-6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                      />
                    </svg>
                  </div>
                  <h3 className="font-display text-xl font-semibold mb-2 text-white">
                    03. Private Cloud Memory
                  </h3>
                  <p className="text-sm text-zinc-400 leading-relaxed">
                    Selective &amp; user-owned memory — say{' '}
                    <span className="text-zinc-200">&ldquo;ye bhool jao&rdquo;</span> anytime to
                    erase stored details instantly.
                  </p>
                </div>

                {/* 4. Cross-Device Continuity */}
                <div className="interactive-card cyber-glass tilt-card rounded-3xl p-7">
                  <div className="w-12 h-12 rounded-2xl bg-white/10 border border-white/10 flex items-center justify-center mb-5 text-white">
                    <svg
                      className="w-6 h-6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                      />
                    </svg>
                  </div>
                  <h3 className="font-display text-xl font-semibold mb-2 text-white">
                    04. Cross-Device Continuity
                  </h3>
                  <p className="text-sm text-zinc-400 leading-relaxed">
                    Instant seamless sync across{' '}
                    <span className="text-zinc-200">Desktop &amp; Mobile</span> powered exclusively
                    by Zantexa cloud infrastructure.
                  </p>
                </div>

                {/* 5. Integrated IDE Workspace */}
                <div className="interactive-card cyber-glass tilt-card rounded-3xl p-7">
                  <div className="w-12 h-12 rounded-2xl bg-white/10 border border-white/10 flex items-center justify-center mb-5 text-white">
                    <svg
                      className="w-6 h-6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"
                      />
                    </svg>
                  </div>
                  <h3 className="font-display text-xl font-semibold mb-2 text-white">
                    05. Integrated IDE Workspace
                  </h3>
                  <p className="text-sm text-zinc-400 leading-relaxed">
                    Create multi-file web projects, review structured edits, and preview live builds
                    directly inside the assistant.
                  </p>
                </div>

                {/* 6. Dynamic Web Search & Citations */}
                <div className="interactive-card cyber-glass tilt-card glow-hania rounded-3xl p-7">
                  <div className="w-12 h-12 rounded-2xl bg-hania/20 border border-hania/30 flex items-center justify-center mb-5 text-hania">
                    <svg
                      className="w-6 h-6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                  </div>
                  <h3 className="font-display text-xl font-semibold mb-2 text-white">
                    06. Dynamic Web Search &amp; Citations
                  </h3>
                  <p className="text-sm text-zinc-400 leading-relaxed">
                    Answers math and coding directly while verifying live news, rates, and external
                    facts with clickable sources.
                  </p>
                </div>
              </div>
            </section>

            {/* ECOSYSTEM & INTELLIGENCE HIGHLIGHTS */}
            <section id="ecosystem" className="max-w-6xl mx-auto px-4 sm:px-6 py-16">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Multilingual Support */}
                <div
                  id="languages"
                  className="interactive-card cyber-glass tilt-card glow-jarvis rounded-3xl p-8 flex flex-col justify-between min-h-[200px]"
                >
                  <div className="flex items-start justify-between mb-6">
                    <span className="px-3 py-1 rounded-full bg-jarvis/15 text-jarvis text-[11px] font-bold tracking-widest uppercase">
                      Multilingual Support
                    </span>
                    <svg
                      className="w-7 h-7 text-jarvis"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9"
                      />
                    </svg>
                  </div>
                  <div>
                    <h3 className="font-display text-2xl sm:text-3xl font-bold mb-1 text-white">
                      English &amp; Urdu
                    </h3>
                    <p className="text-zinc-400 text-sm sm:text-base">
                      + Roman Urdu &amp; Global Languages natively understood.
                    </p>
                  </div>
                </div>

                {/* Real-Time Cloud Sync */}
                <div className="interactive-card cyber-glass tilt-card rounded-3xl p-8 flex flex-col justify-between min-h-[200px] border-jarvis/25 bg-gradient-to-br from-[#1C120C]/80 to-[#0B0B0F]/80">
                  <div className="flex items-start justify-between mb-6">
                    <span className="px-3 py-1 rounded-full bg-white/10 text-amber-300 text-[11px] font-bold tracking-widest uppercase">
                      Always-On
                    </span>
                    <svg
                      className="w-7 h-7 text-amber-300 sync-spin"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                      />
                    </svg>
                  </div>
                  <div>
                    <h3 className="font-display text-2xl sm:text-3xl font-bold mb-1 text-white">
                      Real-Time Cloud Sync
                    </h3>
                    <p className="text-zinc-300/80 text-sm sm:text-base">
                      Instant synchronization across desktop, web, and mobile devices.
                    </p>
                  </div>
                </div>

                {/* Tasks & Reminders */}
                <div className="interactive-card cyber-glass tilt-card glow-jarvis rounded-3xl p-8 flex flex-col justify-between min-h-[200px]">
                  <div className="flex items-start justify-between mb-6">
                    <span className="px-3 py-1 rounded-full bg-jarvis/15 text-jarvis text-[11px] font-bold tracking-widest uppercase">
                      Productivity
                    </span>
                    <svg
                      className="w-7 h-7 text-jarvis"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
                      />
                    </svg>
                  </div>
                  <div>
                    <h3 className="font-display text-2xl sm:text-3xl font-bold mb-1 text-white">
                      Tasks &amp; Reminders
                    </h3>
                    <p className="text-zinc-400 text-sm sm:text-base">
                      Smart Alerts &amp; Push notifications that keep you ahead of schedule.
                    </p>
                  </div>
                </div>

                {/* Dynamic Web Search */}
                <div className="interactive-card cyber-glass tilt-card glow-hania rounded-3xl p-8 flex flex-col justify-between min-h-[200px]">
                  <div className="flex items-start justify-between mb-6">
                    <span className="px-3 py-1 rounded-full bg-hania/15 text-hania text-[11px] font-bold tracking-widest uppercase">
                      Intelligent Grounding
                    </span>
                    <svg
                      className="w-7 h-7 text-hania"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                      />
                    </svg>
                  </div>
                  <div>
                    <h3 className="font-display text-2xl sm:text-3xl font-bold mb-1 text-white">
                      Dynamic Web Search
                    </h3>
                    <p className="text-zinc-400 text-sm sm:text-base">
                      Thinks Before Searching for faster, more accurate real-world grounding.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* INTERACTIVE WORKFLOWS */}
            <section id="workflows" className="max-w-5xl mx-auto px-4 sm:px-6 py-20">
              <div className="text-center mb-10">
                <span className="text-xs font-semibold tracking-[0.25em] uppercase text-hania">
                  Interactive Workflows
                </span>
                <h2 className="font-display text-3xl sm:text-5xl font-bold mt-2 text-white">
                  See Them in Action
                </h2>
              </div>

              <div className="flex flex-wrap justify-center gap-2 mb-6">
                {(
                  [
                    { id: 'voice', label: 'Dual Voice' },
                    { id: 'code', label: 'Code IDE' },
                    { id: 'tasks', label: 'Tasks & Alerts' },
                    { id: 'memory', label: 'Memory & Sync' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    id={`wf-${tab.id}`}
                    onClick={() => setWorkflowKey(tab.id)}
                    className={
                      workflowKey === tab.id
                        ? 'px-4 py-2 rounded-full text-xs font-semibold bg-white text-black border-0 transition-all cursor-pointer'
                        : 'px-4 py-2 rounded-full text-xs font-semibold bg-white/5 border border-white/10 text-zinc-300 hover:bg-white/10 transition-all cursor-pointer'
                    }
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="interactive-card cyber-glass rounded-3xl p-6 sm:p-8 space-y-5">
                <div className="flex items-start gap-3">
                  <span className="px-2.5 py-1 rounded-lg bg-white/10 text-[11px] font-semibold text-zinc-300 shrink-0">
                    You
                  </span>
                  <p id="wf-prompt" className="text-sm sm:text-base text-zinc-100 leading-relaxed m-0">
                    {activeWorkflow.prompt}
                  </p>
                </div>
                <div className="h-px bg-white/10" />
                <div className="flex items-start gap-3">
                  <span id="wf-badge" className={activeWorkflow.badgeClass}>
                    {activeWorkflow.badge}
                  </span>
                  <p
                    id="wf-response"
                    className="text-sm sm:text-base text-zinc-300 leading-relaxed m-0"
                  >
                    {activeWorkflow.response}
                  </p>
                </div>
              </div>
            </section>

            {/* ABOUT ZANTEXA */}
            <section id="about-zantexa" className="max-w-5xl mx-auto px-4 sm:px-6 py-16">
              <div className="interactive-card cyber-glass rounded-3xl p-8 sm:p-12">
                <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                  <div className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-jarvis to-hania text-black font-display font-bold text-lg flex items-center justify-center">
                      Z
                    </span>
                    <div>
                      <p className="font-display font-bold text-lg tracking-wide text-white m-0">
                        Zantexa
                      </p>
                      <p className="text-xs text-zinc-400 m-0">
                        Khairpur Mir&apos;s, Sindh, Pakistan
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <a
                      href="https://web.facebook.com/profile.php?id=61591248119145"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-1.5 rounded-full text-xs font-medium bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-200 transition-all no-underline"
                    >
                      Facebook
                    </a>
                    <a
                      href="https://www.linkedin.com/company/zantexa/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-1.5 rounded-full text-xs font-medium bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-200 transition-all no-underline"
                    >
                      LinkedIn
                    </a>
                  </div>
                </div>

                <p className="text-base sm:text-lg text-zinc-200 leading-relaxed mb-8">
                  Zantexa is a technology company based in Khairpur Mir&apos;s, Sindh, Pakistan. We
                  build websites, mobile apps, AI products, SaaS platforms and automation solutions
                  for businesses, schools, universities and individuals. Zantexa: Where Innovation
                  Meets Technology.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="rounded-2xl bg-white/5 border border-white/10 p-5">
                    <p className="font-display font-semibold text-sm text-jarvis mb-1">
                      Websites &amp; SaaS Platforms
                    </p>
                    <p className="text-xs text-zinc-400 m-0">
                      High-performance web applications built for scale and clarity.
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/5 border border-white/10 p-5">
                    <p className="font-display font-semibold text-sm text-hania mb-1">
                      Mobile Apps &amp; AI Products
                    </p>
                    <p className="text-xs text-zinc-400 m-0">
                      Intelligent cross-platform experiences tailored for daily impact.
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/5 border border-white/10 p-5">
                    <p className="font-display font-semibold text-sm text-amber-300 mb-1">
                      Automation Solutions
                    </p>
                    <p className="text-xs text-zinc-400 m-0">
                      Smart workflows for businesses, schools, universities, and teams.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* Footer */}
            <footer className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-16">
              <div className="h-px w-full bg-gradient-to-r from-transparent via-white/15 to-transparent mb-10" />
              <div className="flex flex-col md:flex-row items-center justify-between gap-6 text-center md:text-left">
                <div className="flex flex-col items-center md:items-start gap-1.5">
                  <div className="font-display font-bold tracking-widest text-sm text-zinc-200 flex items-center gap-2">
                    <span className="flex -space-x-1">
                      <span className="w-2.5 h-2.5 rounded-full bg-jarvis shadow-[0_0_8px_#FF8A3D]" />
                      <span className="w-2.5 h-2.5 rounded-full bg-hania shadow-[0_0_8px_#E05B88]" />
                    </span>
                    <span>JARVIS &amp; HANIA</span>
                  </div>
                  <p className="text-xs text-zinc-400 m-0">
                    Powered by <span className="text-zinc-200 font-medium">Zantexa</span> &middot;
                    Where Innovation Meets Technology
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-5 text-xs text-zinc-400">
                  <a
                    href="#top"
                    onClick={(e) => {
                      e.preventDefault();
                      showView('landing');
                    }}
                    className="hover:text-white transition-colors text-zinc-400 no-underline"
                  >
                    Home
                  </a>
                  <a
                    href="#capabilities"
                    className="hover:text-white transition-colors text-zinc-400 no-underline"
                  >
                    Capabilities
                  </a>
                  <a
                    href="#workflows"
                    className="hover:text-white transition-colors text-zinc-400 no-underline"
                  >
                    Workflows
                  </a>
                  <a
                    href="#about-zantexa"
                    className="hover:text-white transition-colors text-zinc-400 no-underline"
                  >
                    About Zantexa
                  </a>
                  <a
                    href="https://web.facebook.com/profile.php?id=61591248119145"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-white transition-colors text-zinc-400 no-underline"
                  >
                    Facebook
                  </a>
                  <a
                    href="https://www.linkedin.com/company/zantexa/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-white transition-colors text-zinc-400 no-underline"
                  >
                    LinkedIn
                  </a>
                </div>
                <p className="text-xs text-zinc-500 m-0">&copy; 2026 Zantexa. All rights reserved.</p>
              </div>
            </footer>
          </div>
        )}

        {/* SIGN IN VIEW */}
        {effectiveView === 'signin' && (
          <section
            id="view-signin"
            className="min-h-[100dvh] flex items-center justify-center px-4 pt-[calc(7rem+env(safe-area-inset-top))] pb-[calc(4rem+env(safe-area-inset-bottom))]"
          >
            <div className="interactive-card cyber-glass rounded-3xl p-8 sm:p-10 w-full max-w-md">
              <button
                type="button"
                onClick={() => showView('landing')}
                className="text-xs text-zinc-400 hover:text-white mb-6 inline-flex items-center gap-1 bg-transparent border-0 p-0 cursor-pointer"
              >
                &larr; Back to Home
              </button>
              <h2 className="font-display text-3xl font-bold mb-1 text-white">Sign In</h2>
              <p className="text-sm text-zinc-400 mb-6">
                Access your JARVIS &amp; HANIA workspace.
              </p>

              {errorMsg && (
                <div
                  role="alert"
                  className="mb-4 rounded-xl bg-rose-500/15 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-200"
                >
                  {errorMsg}
                </div>
              )}

              <form onSubmit={(e) => handleAuthSubmit(e, 'signin')} className="space-y-4">
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/15 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-jarvis"
                />
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/15 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-jarvis"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => showView('forgot')}
                    className="text-xs text-jarvis hover:underline bg-transparent border-0 p-0 cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={busy !== null}
                  className="w-full py-3 rounded-xl bg-jarvis text-black border-0 font-semibold text-sm hover:opacity-90 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  {busy === 'email' ? <Loader2 size={16} className="animate-spin" /> : 'Sign In'}
                </button>
              </form>
              <div className="flex items-center gap-3 my-5">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-[11px] uppercase tracking-wider text-zinc-500">or</span>
                <div className="h-px flex-1 bg-white/10" />
              </div>
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleGoogleAuth}
                className="w-full py-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-medium text-sm transition-all flex items-center justify-center gap-2.5 cursor-pointer"
              >
                {busy === 'google' ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                    <path
                      fill="#EA4335"
                      d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.8C6.2 7.2 8.9 5 12 5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.7-2.4 3.5l3.7 2.9c2.2-2 3.7-5 3.7-8.6z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.3 14.8c-.2-.8-.4-1.8-.4-2.8s.2-2 .4-2.8L1.6 6.4C.6 8.3 0 10.6 0 12s.6 3.7 1.6 5.6l3.7-2.8z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c3.2 0 6-1.1 8-2.9l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.1-6.7-5l-3.7 2.8C3.5 20.4 7.4 23 12 23z"
                    />
                  </svg>
                )}
                Continue with Google
              </button>
              <p className="text-xs text-zinc-400 text-center mt-6">
                New here?{' '}
                <button
                  type="button"
                  onClick={() => showView('signup')}
                  className="text-white font-semibold hover:underline bg-transparent border-0 p-0 cursor-pointer"
                >
                  Create Account
                </button>
              </p>
            </div>
          </section>
        )}

        {/* CREATE ACCOUNT VIEW */}
        {effectiveView === 'signup' && (
          <section
            id="view-signup"
            className="min-h-[100dvh] flex items-center justify-center px-4 pt-[calc(7rem+env(safe-area-inset-top))] pb-[calc(4rem+env(safe-area-inset-bottom))]"
          >
            <div className="interactive-card cyber-glass rounded-3xl p-8 sm:p-10 w-full max-w-md">
              <button
                type="button"
                onClick={() => showView('landing')}
                className="text-xs text-zinc-400 hover:text-white mb-6 inline-flex items-center gap-1 bg-transparent border-0 p-0 cursor-pointer"
              >
                &larr; Back to Home
              </button>
              <h2 className="font-display text-3xl font-bold mb-1 text-white">Create Account</h2>
              <p className="text-sm text-zinc-400 mb-6">Start with Zantexa&rsquo;s dual AI workspace.</p>

              {errorMsg && (
                <div
                  role="alert"
                  className="mb-4 rounded-xl bg-rose-500/15 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-200"
                >
                  {errorMsg}
                </div>
              )}

              <form onSubmit={(e) => handleAuthSubmit(e, 'signup')} className="space-y-4">
                <input
                  type="text"
                  required
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Full Name"
                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/15 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-jarvis"
                />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/15 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-jarvis"
                />
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/15 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-jarvis"
                />
                <button
                  type="submit"
                  disabled={busy !== null}
                  className="w-full py-3 rounded-xl bg-jarvis text-black border-0 font-semibold text-sm hover:opacity-90 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  {busy === 'email' ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    'Create Account'
                  )}
                </button>
              </form>
              <div className="flex items-center gap-3 my-5">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-[11px] uppercase tracking-wider text-zinc-500">or</span>
                <div className="h-px flex-1 bg-white/10" />
              </div>
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleGoogleAuth}
                className="w-full py-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-medium text-sm transition-all flex items-center justify-center gap-2.5 cursor-pointer"
              >
                {busy === 'google' ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                    <path
                      fill="#EA4335"
                      d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.8C6.2 7.2 8.9 5 12 5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.7-2.4 3.5l3.7 2.9c2.2-2 3.7-5 3.7-8.6z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.3 14.8c-.2-.8-.4-1.8-.4-2.8s.2-2 .4-2.8L1.6 6.4C.6 8.3 0 10.6 0 12s.6 3.7 1.6 5.6l3.7-2.8z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c3.2 0 6-1.1 8-2.9l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.1-6.7-5l-3.7 2.8C3.5 20.4 7.4 23 12 23z"
                    />
                  </svg>
                )}
                Continue with Google
              </button>
              <p className="text-xs text-zinc-400 text-center mt-6">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => showView('signin')}
                  className="text-white font-semibold hover:underline bg-transparent border-0 p-0 cursor-pointer"
                >
                  Sign In
                </button>
              </p>
            </div>
          </section>
        )}

        {/* FORGOT PASSWORD VIEW */}
        {effectiveView === 'forgot' && (
          <section
            id="view-forgot"
            className="min-h-[100dvh] flex items-center justify-center px-4 pt-[calc(7rem+env(safe-area-inset-top))] pb-[calc(4rem+env(safe-area-inset-bottom))]"
          >
            <div className="interactive-card cyber-glass rounded-3xl p-8 sm:p-10 w-full max-w-md">
              <button
                type="button"
                onClick={() => showView('signin')}
                className="text-xs text-zinc-400 hover:text-white mb-6 inline-flex items-center gap-1 bg-transparent border-0 p-0 cursor-pointer"
              >
                &larr; Back to Sign In
              </button>
              <h2 className="font-display text-3xl font-bold mb-1 text-white">Reset Password</h2>
              <p className="text-sm text-zinc-400 mb-6">
                Enter your email to receive a reset link.
              </p>

              {errorMsg && (
                <div
                  role="alert"
                  className="mb-4 rounded-xl bg-rose-500/15 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-200"
                >
                  {errorMsg}
                </div>
              )}

              <form onSubmit={(e) => handleAuthSubmit(e, 'forgot')} className="space-y-4">
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/15 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-jarvis"
                />
                <button
                  type="submit"
                  disabled={busy !== null}
                  className="w-full py-3 rounded-xl bg-jarvis text-black border-0 font-semibold text-sm hover:opacity-90 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  {busy === 'email' ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    'Send Reset Link'
                  )}
                </button>
              </form>
            </div>
          </section>
        )}

        {/* EMAIL VERIFICATION VIEW */}
        {effectiveView === 'verify' && (
          <section
            id="view-verify"
            className="min-h-[100dvh] flex items-center justify-center px-4 pt-[calc(7rem+env(safe-area-inset-top))] pb-[calc(4rem+env(safe-area-inset-bottom))]"
          >
            <div className="interactive-card cyber-glass rounded-3xl p-8 sm:p-10 w-full max-w-md text-center">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 flex items-center justify-center mx-auto mb-5 font-bold text-xl">
                &#10003;
              </div>
              <h2 className="font-display text-2xl font-bold mb-2 text-white">Check Your Email</h2>
              <p id="verify-msg" className="text-sm text-zinc-400 mb-4">
                {unverifiedUser?.email
                  ? `We sent a verification link to ${unverifiedUser.email}. Please confirm to enter your workspace (also check Spam / Junk).`
                  : verifyMessage}
              </p>

              {resendNotice && (
                <div
                  role="status"
                  className="mb-4 rounded-xl bg-emerald-500/15 border border-emerald-500/35 px-3.5 py-2.5 text-xs text-emerald-200 text-left"
                >
                  {resendNotice}
                </div>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  className="mb-4 rounded-xl bg-rose-500/15 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-200 text-left"
                >
                  {errorMsg}
                </div>
              )}

              {unverifiedUser ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={handleCheckVerified}
                    className="w-full py-3 rounded-xl bg-white text-black border-0 font-semibold text-sm hover:opacity-90 transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {busy === 'verify' ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      "I've Verified — Enter Workspace"
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={handleResendVerification}
                    className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-medium text-xs transition-all cursor-pointer"
                  >
                    {busy === 'resend' ? 'Sending...' : 'Resend Verification Email'}
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => {
                      void signOutNativeGoogle();
                      void signOut(auth);
                    }}
                    className="w-full py-2 rounded-xl bg-transparent border-0 text-zinc-400 hover:text-white text-xs transition-all cursor-pointer"
                  >
                    Return to Sign In
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => showView('signin')}
                  className="w-full py-3 rounded-xl bg-white text-black border-0 font-semibold text-sm hover:opacity-90 transition-all cursor-pointer"
                >
                  Return to Sign In
                </button>
              )}
            </div>
          </section>
        )}

        {/* Floating Back-to-Top Button */}
        {showBackToTop && (
          <button
            type="button"
            id="back-to-top-btn"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            title="Back to Top"
            aria-label="Back to Top"
            className="fixed bottom-6 right-6 z-40 w-10 h-10 rounded-full cyber-glass text-zinc-200 hover:text-white hover:border-white/30 flex items-center justify-center transition-all cursor-pointer"
          >
            <svg
              className="w-4 h-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
            </svg>
          </button>
        )}
      </div>

      {/* Floating Exit Full Screen 3D Control (Visible only in Full Screen 3D Mode) */}
      {fullScreen3D && (
        <div id="exit-fullscreen-bar" className="fixed inset-0 z-50 pointer-events-none">
          {/* Top-Left Back Button */}
          <button
            type="button"
            onClick={() => toggleFullScreen3D(false)}
            className="pointer-events-auto fixed top-[calc(1.25rem+env(safe-area-inset-top))] left-[calc(1.25rem+env(safe-area-inset-left))] px-4 py-2 rounded-full text-xs font-semibold cyber-glass text-white hover:bg-white/20 transition-all inline-flex items-center gap-1.5 cursor-pointer"
          >
            <span>&larr;</span>
            <span>Back</span>
          </button>

          {/* Bottom Persona Controls */}
          <div className="pointer-events-auto fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] sm:bottom-[calc(1.5rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-[calc(100vw-1.5rem)] max-w-sm sm:w-auto sm:max-w-none flex flex-wrap sm:flex-nowrap items-center justify-center gap-1.5 sm:gap-2 px-3 py-2 rounded-2xl sm:rounded-full cyber-glass">
            <button
              type="button"
              onClick={() => updatePersona('both')}
              className="px-3 py-1.5 rounded-full text-[11px] sm:text-xs font-medium bg-white/10 hover:bg-white/20 border-0 text-white transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              Dual Sync
            </button>
            <button
              type="button"
              onClick={() => updatePersona('jarvis')}
              className="px-3 py-1.5 rounded-full text-[11px] sm:text-xs font-medium bg-jarvis/20 hover:bg-jarvis/30 text-jarvis border border-jarvis/30 transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              JARVIS
            </button>
            <button
              type="button"
              onClick={() => updatePersona('hania')}
              className="px-3 py-1.5 rounded-full text-[11px] sm:text-xs font-medium bg-hania/20 hover:bg-hania/30 text-hania border border-hania/30 transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              HANIA
            </button>
            <button
              type="button"
              onClick={() => toggleFullScreen3D(false)}
              className="px-3.5 py-1.5 rounded-full text-[11px] sm:text-xs font-semibold bg-white text-black border-0 hover:opacity-90 transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              Exit Full Screen
            </button>
          </div>
        </div>
      )}

      {/* Quick Command Palette (Ctrl+K / Cmd+K) */}
      {cmdOpen && (
        <div
          id="command-palette"
          className="fixed inset-0 z-50 flex items-start justify-center pt-24 px-4 bg-black/60 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCmdOpen(false);
          }}
        >
          <div className="cyber-glass rounded-2xl w-full max-w-md overflow-hidden border border-white/15">
            <div className="flex items-center gap-3 px-4 py-3 border-b border-white/10">
              <svg
                className="w-4 h-4 text-zinc-400 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
              <input
                ref={cmdInputRef}
                id="cmd-input"
                type="text"
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="Type a command or jump to..."
                className="w-full bg-transparent text-sm text-white placeholder-zinc-500 border-0 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setCmdOpen(false)}
                className="text-[11px] px-2 py-0.5 rounded bg-white/10 border-0 text-zinc-400 hover:text-white cursor-pointer"
              >
                ESC
              </button>
            </div>
            <div id="cmd-list" className="max-h-72 overflow-y-auto p-2 space-y-1 text-sm">
              {filteredCommands.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    setCmdOpen(false);
                    item.action();
                  }}
                  className={`cmd-item w-full text-left px-3 py-2 rounded-xl border-0 bg-transparent ${item.hoverClass} ${item.textClass} flex items-center justify-between cursor-pointer`}
                >
                  <span>{item.label}</span>
                  <span className="text-[10px] text-zinc-500">{item.category}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <AppDownloadModal
        open={downloadModalOpen}
        onClose={() => setDownloadModalOpen(false)}
        isInstallable={isInstallable}
        isInstalled={isInstalled}
        isIOS={isIOS}
        onInstallPwa={installPwa}
        forceDark
      />
    </div>
  );
};
