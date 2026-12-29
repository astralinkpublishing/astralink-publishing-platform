const firebaseImports = {
  'firebase/app': ['initializeApp'],
  'firebase/auth': ['connectAuthEmulator', 'GoogleAuthProvider', 'getAuth', 'onAuthStateChanged', 'signInWithPopup', 'signOut', 'sendEmailVerification'],
  'firebase/firestore': [
    'collection', 'connectFirestoreEmulator', 'doc', 'getDoc', 'getDocs', 'getDocFromServer', 'getDocsFromServer', 'getFirestore', 'initializeFirestore', 'limit', 'query',
    'startAfter', 'runTransaction', 'serverTimestamp', 'setDoc', 'updateDoc', 'where', 'writeBatch',
  ],
};

// Only the synthetic Vite mode registers this plugin. Unexpected SDK imports fail the preview build.
export function localFirebase() {
  const prefix = '\0ppms-preview:';
  return {
    name: 'ppms-preview-local-firebase',
    enforce: 'pre',
    resolveId(id) {
      if (!id.startsWith('firebase/')) return null;
      if (!Object.hasOwn(firebaseImports, id)) throw new Error('Unreviewed Firebase import in preview: ' + id);
      return prefix + id;
    },
    load(id) {
      if (!id.startsWith(prefix)) return null;
      const names = firebaseImports[id.slice(prefix.length)];
      return 'function blocked(){throw new Error("Firebase is unavailable in isolated preview.");}\n' +
        names.map(name => 'export const ' + name + ' = blocked;').join('\n');
    },
  };
}
