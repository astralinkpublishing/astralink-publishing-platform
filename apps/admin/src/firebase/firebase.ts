import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, initializeFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

import { isolatedPreview } from '../domain/preview';

function disabledInPreview<T extends object>(): T {
  return new Proxy({} as T, {
    get() { throw new Error('Firebase is unavailable in isolated preview.'); },
  });
}

const emulator = import.meta.env.MODE === 'ppms-emulator';
const staging = import.meta.env.MODE === 'ppms-staging';
const demoProject = 'demo-astralink-admin-41a';
if (emulator && !['localhost','127.0.0.1'].includes(location.hostname)) {
  throw new Error('Publishing emulators are available only on localhost.');
}
const app = isolatedPreview ? null : initializeApp(emulator
  ? {projectId:demoProject,apiKey:'astralink-local-emulator'} : firebaseConfig);
const databaseId = emulator ? '(default)' : firebaseConfig.firestoreDatabaseId;
function initAdminFirestore(): ReturnType<typeof getFirestore> {
  if (isolatedPreview) return disabledInPreview<ReturnType<typeof getFirestore>>();
  if (emulator) return getFirestore(app!, databaseId);
  try {
    return initializeFirestore(app!, { experimentalAutoDetectLongPolling: true }, databaseId);
  } catch {
    return getFirestore(app!, databaseId);
  }
}
export const db = initAdminFirestore();
export const auth = isolatedPreview ? disabledInPreview<ReturnType<typeof getAuth>>() : getAuth(app!);
if (emulator) {
  connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
  connectFirestoreEmulator(db,'127.0.0.1',8080);
}
export const FIREBASE_PROJECT_ID = isolatedPreview ? 'isolated-preview' : emulator ? demoProject : firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = isolatedPreview ? 'isolated-preview' : databaseId;
export const BOOTSTRAPPED_ADMIN_EMAIL = isolatedPreview || emulator || staging ? '' : 'astralinkpublishing@gmail.com';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export function handleFirestoreError(error: unknown, operationType: OperationType, _path: string | null): never {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  const safeCode = /^[a-z-]+(?:\/[a-z-]+)?$/.test(code) ? code : 'unknown';
  throw new Error(JSON.stringify({ error: 'Firestore ' + operationType + ' failed (' + safeCode + ').' }));
}
