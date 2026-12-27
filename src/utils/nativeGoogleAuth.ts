import { GoogleAuthProvider, signInWithCredential, type UserCredential } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth } from '../firebase.ts';
import { isCapacitorNative } from './appRelease.ts';

export interface NativeGoogleSignInResult {
  idToken?: string | null;
  userId?: string | null;
  email?: string | null;
  displayName?: string | null;
}

export interface NativeGoogleSignInPlugin {
  initialize: (options: { clientId: string; scopes?: string[] }) => Promise<void>;
  signIn: (options?: { nonce?: string }) => Promise<NativeGoogleSignInResult>;
  signOut: () => Promise<void>;
}

interface CapacitorGlobalShape {
  Plugins?: {
    GoogleSignIn?: NativeGoogleSignInPlugin;
  };
}

let initializedClientId: string | null = null;

export function getGoogleWebClientId(): string {
  const envId =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID as string | undefined)
      : undefined;
  return (envId || firebaseConfig.oAuthClientId || '').trim();
}

export function getNativeGoogleSignInPlugin(
  win: unknown = typeof window !== 'undefined' ? window : undefined,
): NativeGoogleSignInPlugin | null {
  if (!win || typeof win !== 'object') return null;
  const cap = (win as { Capacitor?: CapacitorGlobalShape }).Capacitor;
  const plugin = cap?.Plugins?.GoogleSignIn;
  if (
    plugin &&
    typeof plugin.initialize === 'function' &&
    typeof plugin.signIn === 'function'
  ) {
    return plugin;
  }
  return null;
}

export function mapNativeGoogleError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').toUpperCase()
      : '';
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message?: unknown }).message || '')
        : typeof err === 'string'
          ? err
          : '';
  const lower = msg.toLowerCase();

  if (code === 'SIGN_IN_CANCELED' || lower.includes('canceled') || lower.includes('cancelled')) {
    return 'Google sign-in was canceled.';
  }
  if (code === 'NO_CREDENTIAL_AVAILABLE' || lower.includes('no credential')) {
    return 'No Google account is signed in on this Android phone yet. Add a Google account in device Settings or use Email & Password.';
  }
  if (
    code === 'PROVIDER_CONFIGURATION_ERROR' ||
    lower.includes('unregistered_on_api_console') ||
    lower.includes('account reauth failed') ||
    lower.includes('developer_error')
  ) {
    return 'Google Sign-In SHA-1 / Android OAuth setup is incomplete for com.zantexa.jarvishania. Add the APK SHA-1 fingerprint in Firebase Console → Project Settings → Android App (com.zantexa.jarvishania), or sign in with Email & Password.';
  }
  if (msg) {
    return msg.replace(/^Error:\s*/i, '').slice(0, 180);
  }
  return 'Native Google sign-in failed. Please try again or use Email & Password.';
}

export async function signInWithNativeGoogle(): Promise<UserCredential> {
  if (!isCapacitorNative()) {
    throw new Error('Native Google Sign-In is only available inside the installed mobile app.');
  }
  const plugin = getNativeGoogleSignInPlugin();
  if (!plugin) {
    throw new Error(
      'Native Google Sign-In plugin is not bundled in this APK build. Rebuild the APK from GitHub Actions or sign in with Email & Password.',
    );
  }
  const clientId = getGoogleWebClientId();
  if (!clientId) {
    throw new Error('Missing Google Web Client ID (oAuthClientId) in Firebase configuration.');
  }

  if (initializedClientId !== clientId) {
    await plugin.initialize({ clientId });
    initializedClientId = clientId;
  }

  const result = await plugin.signIn();
  if (!result?.idToken) {
    throw new Error('Google Sign-In did not return an ID token. Please try again.');
  }

  const credential = GoogleAuthProvider.credential(result.idToken);
  return signInWithCredential(auth, credential);
}

export async function signOutNativeGoogle(): Promise<void> {
  if (!isCapacitorNative()) return;
  const plugin = getNativeGoogleSignInPlugin();
  if (!plugin || typeof plugin.signOut !== 'function') return;
  try {
    await plugin.signOut();
  } catch {
    // Ignore native sign-out failure if not previously signed in natively
  }
}
