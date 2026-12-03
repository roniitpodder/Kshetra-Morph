import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';

interface FirebaseClientConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  measurementId?: string;
  firestoreDatabaseId?: string;
}

function loadOptionalAppletConfig(): FirebaseClientConfig {
  try {
    // Under Vite/browser builds, import.meta.glob statically resolves optional root config if present.
    // Under Node (tsx --test), import.meta.glob is undefined and safely skipped.
    const metaAny = import.meta as unknown as {
      glob?: (pattern: string, opts: { eager: boolean }) => Record<string, unknown>;
    };
    if (typeof metaAny?.glob === 'function') {
      const modules = metaAny.glob('/firebase-applet-config.json', { eager: true });
      const mod = modules['/firebase-applet-config.json'] as { default?: FirebaseClientConfig } | FirebaseClientConfig | undefined;
      if (mod && typeof mod === 'object') {
        return ('default' in mod && mod.default ? mod.default : mod) as FirebaseClientConfig;
      }
    }
  } catch {
    // Optional file missing or invalid; continue with environment variables
  }
  return {};
}

function readEnv(key: string): string | undefined {
  const viteEnv =
    typeof import.meta !== 'undefined'
      ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      : undefined;
  const fromVite = viteEnv?.[key];
  if (fromVite && fromVite.trim().length > 0) return fromVite.trim();
  const fromProcess = typeof process !== 'undefined' ? process.env?.[key] : undefined;
  if (fromProcess && fromProcess.trim().length > 0) return fromProcess.trim();
  return undefined;
}

const optionalFileCfg = loadOptionalAppletConfig();

const firebaseConfig: FirebaseClientConfig = {
  apiKey: readEnv('VITE_FIREBASE_API_KEY') ?? optionalFileCfg.apiKey,
  authDomain: readEnv('VITE_FIREBASE_AUTH_DOMAIN') ?? optionalFileCfg.authDomain,
  projectId: readEnv('VITE_FIREBASE_PROJECT_ID') ?? optionalFileCfg.projectId,
  storageBucket: readEnv('VITE_FIREBASE_STORAGE_BUCKET') ?? optionalFileCfg.storageBucket,
  messagingSenderId:
    readEnv('VITE_FIREBASE_MESSAGING_SENDER_ID') ?? optionalFileCfg.messagingSenderId,
  appId: readEnv('VITE_FIREBASE_APP_ID') ?? optionalFileCfg.appId,
  measurementId: readEnv('VITE_FIREBASE_MEASUREMENT_ID') ?? optionalFileCfg.measurementId,
  firestoreDatabaseId:
    readEnv('VITE_FIREBASE_FIRESTORE_DATABASE_ID') ??
    optionalFileCfg.firestoreDatabaseId ??
    '(default)',
};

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

export interface FirebaseConnectionReadiness {
  configured: boolean;
  reachable: boolean;
  signedIn: boolean;
  emailVerified: boolean;
  rulesReady: boolean;
  message: string;
}

let appInstance: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;

export function hasValidFirebaseConfig(): boolean {
  return Boolean(
    firebaseConfig &&
      firebaseConfig.projectId &&
      firebaseConfig.projectId !== 'remixed-project-id' &&
      firebaseConfig.projectId !== 'your-project-id' &&
      firebaseConfig.apiKey &&
      firebaseConfig.apiKey !== 'YOUR_FIREBASE_WEB_API_KEY' &&
      firebaseConfig.firestoreDatabaseId
  );
}

export function getFirebaseServices(): {
  app: FirebaseApp;
  db: Firestore;
  auth: Auth;
} | null {
  if (!hasValidFirebaseConfig()) return null;
  if (!appInstance) {
    appInstance = initializeApp(firebaseConfig);
    dbInstance = getFirestore(appInstance, firebaseConfig.firestoreDatabaseId || '(default)');
    authInstance = getAuth(appInstance);
  }
  return {
    app: appInstance,
    db: dbInstance!,
    auth: authInstance!,
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const services = getFirebaseServices();
  const currentUser = services?.auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<{
  reachable: boolean;
  rulesReady: boolean;
  error?: string;
}> {
  const services = getFirebaseServices();
  if (!services) {
    return {
      reachable: false,
      rulesReady: false,
      error: 'Connected mode unavailable: Firebase config missing (running in local mode).',
    };
  }
  try {
    await getDocFromServer(doc(services.db, 'test', 'connection'));
    return { reachable: true, rulesReady: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      return {
        reachable: false,
        rulesReady: false,
        error: 'Firestore client is offline or unreachable.',
      };
    }
    if (msg.toLowerCase().includes('permission')) {
      return {
        reachable: true,
        rulesReady: false,
        error: 'Connected mode unavailable: rules not deployed or not signed in',
      };
    }
    return {
      reachable: true,
      rulesReady: false,
      error: `Connected mode unavailable: ${msg}`,
    };
  }
}

export async function getFirebaseConnectionReadiness(): Promise<FirebaseConnectionReadiness> {
  const configured = hasValidFirebaseConfig();
  if (!configured) {
    return {
      configured: false,
      reachable: false,
      signedIn: false,
      emailVerified: false,
      rulesReady: false,
      message: 'Connected mode unavailable: Firebase keys not configured (using Local Offline Mode).',
    };
  }
  const services = getFirebaseServices();
  const user = services?.auth.currentUser ?? null;
  const signedIn = Boolean(user);
  const emailVerified = Boolean(user?.emailVerified);
  const conn = await testFirestoreConnection();

  if (!conn.reachable) {
    return {
      configured: true,
      reachable: false,
      signedIn,
      emailVerified,
      rulesReady: false,
      message: conn.error ?? 'Connected mode unavailable: Firestore unreachable.',
    };
  }
  if (!signedIn || !emailVerified || !conn.rulesReady) {
    return {
      configured: true,
      reachable: true,
      signedIn,
      emailVerified,
      rulesReady: conn.rulesReady,
      message: 'Connected mode unavailable: rules not deployed or not signed in',
    };
  }
  return {
    configured: true,
    reachable: true,
    signedIn: true,
    emailVerified: true,
    rulesReady: true,
    message: 'Connected to Firebase Auth & Firestore.',
  };
}
