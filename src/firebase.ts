import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  persistentSingleTabManager,
  setLogLevel,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { cleanErrorMessage, isTransientNetworkError } from './utils/chatRetry.ts';

const app = initializeApp(firebaseConfig);

// Suppress internal SDK retry noise when cellular/proxy networks drop briefly;
// application-level failures still flow through handleFirestoreError.
try {
  setLogLevel('silent');
} catch {
  // Ignore if SDK log level cannot be set in restricted environments
}

function createResilientFirestore(): Firestore {
  const dbId = firebaseConfig.firestoreDatabaseId;
  // Tier 1: Multi-tab persistent IndexedDB cache (best for desktop & multi-tab)
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      dbId,
    );
  } catch (err) {
    console.warn('Firestore multi-tab cache unavailable, falling back to single-tab cache:', err);
  }
  // Tier 2: Single-tab persistent IndexedDB cache (helps older iOS Safari / WebViews)
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: persistentLocalCache({
          tabManager: persistentSingleTabManager({ forceOwnership: false }),
        }),
      },
      dbId,
    );
  } catch (err) {
    console.warn('Firestore persistent cache unavailable, falling back to memory cache:', err);
  }
  // Tier 3: Pure in-memory cache (never throws in private browsing / blocked IndexedDB)
  return initializeFirestore(
    app,
    {
      experimentalForceLongPolling: true,
      localCache: memoryLocalCache(),
    },
    dbId,
  );
}

// CRITICAL: Explicit database ID from firebase-applet-config.json.
// Force XHR long-polling to prevent WebChannel HTTP/2 stream `[code=unavailable]` errors
// inside iframes, mobile carriers, and proxied environments.
export const db = createResilientFirestore();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export { cleanErrorMessage };

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const cleanMessage = cleanErrorMessage(error);
  const rawMessage = error instanceof Error ? error.message : String(error);

  const errInfo: FirestoreErrorInfo = {
    error: rawMessage,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };

  if (isTransientNetworkError(error)) {
    console.info('Firestore offline/transient notice:', cleanMessage);
  } else {
    console.error('Firestore Error: ', JSON.stringify(errInfo));
  }
  throw new Error(cleanMessage);
}

let connectionVerified = false;

async function testConnection() {
  if (connectionVerified) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    connectionVerified = true;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
      // Server was reached cleanly and enforced security rules.
      connectionVerified = true;
      return;
    }
    if (msg.includes('the client is offline')) {
      console.info('Firestore operating in offline cache mode until connection returns.');
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    void testConnection();
  });

  if (navigator.onLine !== false) {
    window.setTimeout(() => {
      void testConnection();
    }, 1500);
  }
}
