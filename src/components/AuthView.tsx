import React, { useState } from 'react';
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
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  MailCheck,
  RefreshCw,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase.ts';
import { AuraOrb } from './AuraOrb.tsx';

interface AuthViewProps {
  unverifiedUser: User | null;
  onVerificationComplete: () => Promise<void>;
}

type AuthMode = 'signin' | 'signup' | 'forgot';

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
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled yet in Firebase Console (Authentication > Sign-in method). You can use Continue with Google right away, or enable Email/Password in Firebase Console.';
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
  const [mode, setMode] = useState<AuthMode>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<'google' | 'email' | 'verify' | 'resend' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy('google');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMsg('Please enter your email address.');
      return;
    }

    if (mode === 'forgot') {
      setBusy('email');
      try {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setInfoMsg(`Password reset link sent to ${trimmedEmail}. Check your inbox.`);
      } catch (err) {
        setErrorMsg(mapAuthError(err));
      } finally {
        setBusy(null);
      }
      return;
    }

    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'signup' && !fullName.trim()) {
      setErrorMsg('Please enter your name to create an account.');
      return;
    }

    setBusy('email');
    try {
      if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        if (fullName.trim()) {
          await updateProfile(cred.user, { displayName: fullName.trim().slice(0, 80) });
        }
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // User can trigger resend from the verification screen
        }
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
    if (!unverifiedUser) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy('verify');
    try {
      await unverifiedUser.reload();
      await unverifiedUser.getIdToken(true);
      if (auth.currentUser?.emailVerified) {
        await onVerificationComplete();
      } else {
        setErrorMsg('Email is not verified yet. Please click the verification link sent to your inbox first.');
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
    setInfoMsg(null);
    setBusy('resend');
    try {
      await sendEmailVerification(unverifiedUser);
      setInfoMsg(`Verification email sent to ${unverifiedUser.email}.`);
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="aura-stage-bg flex min-h-screen w-full items-start justify-center overflow-y-auto px-4 py-5 sm:px-6 sm:py-8 lg:items-center lg:px-10"
      style={{ color: 'var(--text-primary)' }}
    >
      <div className="mx-auto grid w-full max-w-[1040px] items-stretch gap-5 lg:grid-cols-[1.08fr_0.92fr] lg:gap-12">
        {/* Left Editorial Brand & Workspace Overview */}
        <section className="flex flex-col justify-between py-1 lg:py-6">
          <div>
            <div className="flex items-center gap-3">
              <AuraOrb assistant="jarvis" size="md" state="idle" />
              <span
                className="font-serif-display text-[22px] font-medium tracking-[-0.02em] sm:text-[26px]"
                style={{ color: 'var(--text-primary)' }}
              >
                JARVIS &amp; HANIA
              </span>
            </div>

            <h1
              className="mt-3 max-w-[18ch] text-[26px] leading-[1.14] font-bold tracking-[-0.03em] sm:mt-7 sm:max-w-[16ch] sm:text-[44px]"
              style={{ color: 'var(--text-primary)', textWrap: 'balance' as const }}
            >
              One intelligent workspace with real memory.
            </h1>

            <p
              className="mt-2 max-w-[52ch] text-[13.5px] leading-relaxed sm:mt-4 sm:text-[15.5px]"
              style={{ color: 'var(--text-muted)' }}
            >
              Sign in to sync your chats, IDE projects, and durable personal memory securely with
              Firebase Firestore across every session and device.
            </p>
          </div>

          <div
            className="mt-8 hidden grid-cols-1 gap-5 border-t pt-6 sm:grid sm:grid-cols-3"
            style={{ borderColor: 'var(--border-main)' }}
          >
            <div>
              <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Selective memory
              </div>
              <p className="mt-1 text-[13px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                Remembers durable facts you share without guessing or saving sensitive details.
              </p>
            </div>
            <div>
              <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Full privacy control
              </div>
              <p className="mt-1 text-[13px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                Say &ldquo;ye bhool jao&rdquo; anytime to erase a fact immediately from cloud storage.
              </p>
            </div>
            <div>
              <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Dual intelligence
              </div>
              <p className="mt-1 text-[13px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                JARVIS and HANIA share English, Urdu, and Roman Urdu context seamlessly.
              </p>
            </div>
          </div>
        </section>

        {/* Right Single-Elevation Auth Card */}
        <section
          className="fade-up flex flex-col justify-center rounded-2xl border p-5 sm:p-8"
          style={{
            backgroundColor: 'var(--bg-card-solid)',
            borderColor: 'var(--border-card)',
            boxShadow: 'var(--shadow-card)',
          }}
        >
          {unverifiedUser ? (
            <div>
              <div
                className="flex h-11 w-11 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: 'var(--bg-active-soft)',
                  color: 'var(--accent-strong)',
                }}
              >
                <MailCheck size={22} />
              </div>

              <h2 className="mt-4 m-0 text-[22px] font-bold tracking-[-0.02em]">
                Verify your email
              </h2>
              <p className="mt-2 text-[14px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                We sent a verification link to{' '}
                <strong style={{ color: 'var(--text-primary)' }}>{unverifiedUser.email}</strong>.
                Verify your address to unlock your private cloud memory and workspace.
              </p>

              {errorMsg && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px]"
                  style={{
                    backgroundColor: 'var(--status-danger-bg)',
                    borderColor: 'var(--status-danger-border)',
                    color: 'var(--status-danger)',
                  }}
                >
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {infoMsg && (
                <div
                  className="mt-4 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px]"
                  style={{
                    backgroundColor: 'var(--status-ok-bg)',
                    borderColor: 'transparent',
                    color: 'var(--status-ok-text)',
                  }}
                >
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
                  <span>{infoMsg}</span>
                </div>
              )}

              <div className="mt-6 flex flex-col gap-2.5">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={handleCheckVerified}
                  className="jv-press jv-focus flex h-11 w-full items-center justify-center gap-2 rounded-xl border-0 text-[14px] font-semibold text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  {busy === 'verify' ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={16} />
                  )}
                  <span>I&apos;ve verified — Continue</span>
                </button>

                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={handleResendVerification}
                  className="jv-hover jv-focus flex h-11 w-full items-center justify-center gap-2 rounded-xl border text-[13.5px] font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-input)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {busy === 'resend' ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <RefreshCw size={15} />
                  )}
                  <span>Resend verification email</span>
                </button>

                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void signOut(auth)}
                  className="jv-hover jv-focus mt-1 flex h-10 w-full items-center justify-center gap-2 rounded-xl border-0 bg-transparent text-[13px] font-semibold"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <LogOut size={14} />
                  <span>Sign in with a different account</span>
                </button>
              </div>
            </div>
          ) : (
            <div>
              {mode !== 'forgot' && (
                <div
                  role="tablist"
                  aria-label="Authentication mode"
                  className="mb-4 grid grid-cols-2 rounded-xl border p-1 sm:mb-6"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-main)',
                  }}
                >
                  {(
                    [
                      { id: 'signin', label: 'Sign In' },
                      { id: 'signup', label: 'Create Account' },
                    ] as const
                  ).map((item) => {
                    const active = mode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setMode(item.id);
                          setErrorMsg(null);
                          setInfoMsg(null);
                        }}
                        className="jv-focus h-9 rounded-lg border-0 text-[13.5px] font-semibold whitespace-nowrap transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--bg-card-solid)' : 'transparent',
                          color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                          boxShadow: active ? '0 1px 3px rgba(42,31,23,0.08)' : 'none',
                        }}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              )}

              <h2 className="m-0 text-[22px] font-bold tracking-[-0.02em]">
                {mode === 'signin'
                  ? 'Welcome back'
                  : mode === 'signup'
                    ? 'Create your workspace'
                    : 'Reset your password'}
              </h2>
              <p className="mt-1 mb-5 text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
                {mode === 'signin'
                  ? 'Sign in with Google or your email to continue.'
                  : mode === 'signup'
                    ? 'Start with a clean personal workspace backed by cloud memory.'
                    : 'Enter your account email and we will send a reset link.'}
              </p>

              {mode !== 'forgot' && (
                <>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={handleGoogleLogin}
                    className="jv-hover jv-press jv-focus flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border text-[14px] font-semibold whitespace-nowrap"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-input)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {busy === 'google' ? (
                      <Loader2 size={17} className="animate-spin" />
                    ) : (
                      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#EA4335"
                          d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12Z"
                        />
                        <path
                          fill="#34A853"
                          d="M3.3 7.5 6.5 9.8C7.4 7.7 9.5 6.2 12 6.2c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 8.2 2.2 5 4.3 3.3 7.5Z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M12 21.8c2.6 0 4.8-.9 6.4-2.4l-3-2.5c-.8.6-1.9 1-3.4 1-2.6 0-4.7-1.7-5.5-4.1l-3.2 2.5C5 19.6 8.2 21.8 12 21.8Z"
                        />
                        <path
                          fill="#4285F4"
                          d="M21.4 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.5c-.3 1.3-1 2.4-2.1 3.1l3 2.5c1.8-1.6 3-4.1 3-7.9Z"
                        />
                      </svg>
                    )}
                    <span>Continue with Google</span>
                  </button>

                  <div className="my-3.5 flex items-center gap-3 sm:my-5">
                    <div className="h-px flex-1" style={{ backgroundColor: 'var(--border-soft)' }} />
                    <span className="text-[12px] font-medium" style={{ color: 'var(--text-faint)' }}>
                      or with email
                    </span>
                    <div className="h-px flex-1" style={{ backgroundColor: 'var(--border-soft)' }} />
                  </div>
                </>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  className="mb-4 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px]"
                  style={{
                    backgroundColor: 'var(--status-danger-bg)',
                    borderColor: 'var(--status-danger-border)',
                    color: 'var(--status-danger)',
                  }}
                >
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {infoMsg && (
                <div
                  className="mb-4 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px]"
                  style={{
                    backgroundColor: 'var(--status-ok-bg)',
                    borderColor: 'transparent',
                    color: 'var(--status-ok-text)',
                  }}
                >
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
                  <span>{infoMsg}</span>
                </div>
              )}

              <form onSubmit={handleEmailSubmit} className="space-y-3.5">
                {mode === 'signup' && (
                  <div>
                    <label
                      htmlFor="auth-fullname"
                      className="mb-1.5 block text-[13px] font-semibold"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Your name
                    </label>
                    <input
                      id="auth-fullname"
                      type="text"
                      autoComplete="name"
                      maxLength={80}
                      placeholder="e.g. Ali Raza"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="jv-focus h-11 w-full rounded-xl border px-3.5 text-[14px] outline-none"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-input)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="mb-1.5 block text-[13px] font-semibold"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Email address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    maxLength={254}
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="jv-focus h-11 w-full rounded-xl border px-3.5 text-[14px] outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-input)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>

                {mode !== 'forgot' && (
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label
                        htmlFor="auth-password"
                        className="text-[13px] font-semibold"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Password
                      </label>
                      {mode === 'signin' && (
                        <button
                          type="button"
                          onClick={() => {
                            setMode('forgot');
                            setErrorMsg(null);
                            setInfoMsg(null);
                          }}
                          className="jv-focus border-0 bg-transparent p-0 text-[12.5px] font-semibold hover:underline"
                          style={{ color: 'var(--accent-strong)' }}
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                        placeholder={mode === 'signup' ? 'At least 6 characters' : 'Enter your password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="jv-focus h-11 w-full rounded-xl border pr-11 pl-3.5 text-[14px] outline-none"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--border-input)',
                          color: 'var(--text-primary)',
                        }}
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowPassword((v) => !v)}
                        className="jv-focus absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg border-0 bg-transparent"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy !== null}
                  className="jv-press jv-focus mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl border-0 text-[14px] font-semibold text-white whitespace-nowrap"
                  style={{
                    backgroundColor: 'var(--accent)',
                    boxShadow: 'var(--shadow-cta)',
                  }}
                >
                  {busy === 'email' ? (
                    <Loader2 size={17} className="animate-spin" />
                  ) : (
                    <>
                      <span>
                        {mode === 'signin'
                          ? 'Sign In'
                          : mode === 'signup'
                            ? 'Create Account'
                            : 'Send Reset Link'}
                      </span>
                      <ArrowRight size={16} />
                    </>
                  )}
                </button>

                {mode === 'forgot' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signin');
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                    className="jv-hover jv-focus flex h-10 w-full items-center justify-center rounded-xl border-0 bg-transparent text-[13px] font-semibold"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Back to Sign In
                  </button>
                )}
              </form>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
