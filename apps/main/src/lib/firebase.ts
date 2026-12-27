import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import productionFirebaseConfig from '../../firebase-applet-config.json';
import { combinedConfig, requireStagingFirebaseConfig, stagedAgreementsEnabled } from '../features/agreements/stagingConfig';

const browserTest = import.meta.env?.MODE === 'browser-test';
const emulatorProject = import.meta.env?.VITE_BROWSER_TEST_PROJECT;
const emulatorAuth = import.meta.env?.VITE_BROWSER_TEST_AUTH;
const emulatorFirestore = import.meta.env?.VITE_BROWSER_TEST_FIRESTORE;
if (browserTest && (
  !/^demo-astralink-browser(?:-agreements|-cutover|-stage)?$/.test(emulatorProject || '') ||
  !/^127\.0\.0\.1:\d+$/.test(emulatorAuth || '') ||
  !/^127\.0\.0\.1:\d+$/.test(emulatorFirestore || '')
)) {
  throw new Error('Browser tests require an Astralink demo project and loopback emulators.');
}

if (browserTest && combinedConfig && (combinedConfig.projectId !== emulatorProject || combinedConfig.firestoreDatabaseId !== '(default)')) {
  throw new Error('Combined browser fixture target mismatch.');
}
const firebaseConfig = browserTest
  ? { projectId: emulatorProject, apiKey: 'synthetic-browser-fixture', authDomain: 'localhost', firestoreDatabaseId: '(default)' }
  : combinedConfig ? combinedConfig : stagedAgreementsEnabled
    ? requireStagingFirebaseConfig(import.meta.env.VITE_STAGING_FIREBASE_CONFIG, productionFirebaseConfig.projectId)
    : productionFirebaseConfig;

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

if (combinedConfig && app.options.projectId !== combinedConfig.projectId) {
  throw new Error('Firebase was initialized for a different project.');
}

function initFirestoreDb(): Firestore {
  const databaseId = firebaseConfig.firestoreDatabaseId;
  if (typeof window === 'undefined') {
    return getFirestore(app, databaseId);
  }
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: {
          timeoutSeconds: 20,
        },
      },
      databaseId
    );
  } catch {
    return getFirestore(app, databaseId);
  }
}

export const db = initFirestoreDb();
export const auth = getAuth(app);
if (browserTest) {
  connectAuthEmulator(auth, 'http://' + emulatorAuth, { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', Number(emulatorFirestore.split(':')[1]));
}
export const WEB3FORMS_ACCESS_KEY = "cf806b4d-89f1-4e43-b229-b2027c279a9e";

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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (combinedConfig || stagedAgreementsEnabled || browserTest) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();
