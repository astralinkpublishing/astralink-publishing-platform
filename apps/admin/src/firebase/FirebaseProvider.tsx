import { isolatedPreview, syntheticPreviewAllowed } from '../domain/preview';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, db, handleFirestoreError, OperationType } from './firebase';
import { loadAuthorPortalAccessState } from './authorPortalStore';
import { buildSessionKey } from '../domain/sessionGuard';
import type { Author } from '../features/authors/crmModel';

export const ADMIN_INACTIVITY_LIMIT_MS = 15 * 60 * 1000;
export const ADMIN_LAST_ACTIVE_STORAGE_KEY = 'astralink_admin_last_active_ts';

interface FirebaseContextValue {
  authReady: boolean;
  user: User | null;
  isAdmin: boolean;
  adminChecked: boolean;
  authorProfile: Author | null;
  accountProfile: Author | null;
  authorChecked: boolean;
  refreshIdentity: () => void;
  authError: string;
  sessionExpiredNotice: string;
  signingIn: boolean;
  demoMode: boolean;
  sessionGeneration: number;
  sessionKey: string;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  enterDemoMode: () => void;
  exitDemoMode: () => void;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

function readLastActiveTs(): number {
  try {
    const raw = localStorage.getItem(ADMIN_LAST_ACTIVE_STORAGE_KEY);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writeLastActiveTs(ts: number) {
  try {
    localStorage.setItem(ADMIN_LAST_ACTIVE_STORAGE_KEY, String(ts));
  } catch {
    // Storage unavailable in restricted browser context
  }
}

function clearLastActiveTs() {
  try {
    localStorage.removeItem(ADMIN_LAST_ACTIVE_STORAGE_KEY);
  } catch {
    // Ignore storage clear errors
  }
}

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(isolatedPreview);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminChecked, setAdminChecked] = useState(false);
  const [authorProfile, setAuthorProfile] = useState<Author | null>(null);
  const [accountProfile, setAccountProfile] = useState<Author | null>(null);
  const [authorChecked, setAuthorChecked] = useState(false);
  const [identityRefreshNonce, setIdentityRefreshNonce] = useState(0);
  const [authError, setAuthError] = useState('');
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [sessionGeneration, setSessionGeneration] = useState(1);

  const sessionGenRef = useRef(1);
  const currentUidRef = useRef<string | null>(null);

  const bumpSessionGeneration = (nextUid: string | null) => {
    sessionGenRef.current += 1;
    currentUidRef.current = nextUid;
    setSessionGeneration(sessionGenRef.current);
    return sessionGenRef.current;
  };

  useEffect(() => {
    if (isolatedPreview) return;
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      const nextUid = nextUser?.uid ?? null;
      const uidChanged = currentUidRef.current !== nextUid;
      if (uidChanged) {
        bumpSessionGeneration(nextUid);
        // Immediately revoke prior user's identity claims before any async verification runs
        setIsAdmin(false);
        setAuthorProfile(null);
        setAccountProfile(null);
        setAuthError('');
      }
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setDemoMode(false);
        if (uidChanged) {
          setAdminChecked(false);
          setAuthorChecked(false);
        }
      } else {
        setIsAdmin(false);
        setAdminChecked(true);
        setAuthorProfile(null);
        setAccountProfile(null);
        setAuthorChecked(true);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    const capturedGen = sessionGenRef.current;
    const capturedUid = user.uid;
    let cancelled = false;
    const isStillCurrent = () =>
      !cancelled &&
      sessionGenRef.current === capturedGen &&
      currentUidRef.current === capturedUid;

    const isRefresh = identityRefreshNonce > 0;
    if (!isRefresh) {
      setIsAdmin(false);
      setAdminChecked(false);
      setAuthorChecked(false);
      setAuthorProfile(null);
      setAccountProfile(null);
    }
    setAuthError('');

    const verifyIdentity = async () => {
      let adminAllowed = false;

      if (
        user.emailVerified &&
        user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
      ) {
        adminAllowed = true;
      } else {
        const adminPath = `admins/${user.uid}`;
        try {
          const snap = await getDoc(doc(db, 'admins', user.uid));
          if (!isStillCurrent()) return;
          const data = snap.data();
          adminAllowed = Boolean(
            snap.exists() &&
              user.emailVerified &&
              data?.role === 'admin' &&
              data?.active === true,
          );
        } catch (err) {
          if (!isStillCurrent()) return;
          const message = err instanceof Error ? err.message : String(err);
          if (
            !message.includes('permission-denied') &&
            !message.includes('Missing or insufficient permissions')
          ) {
            try {
              handleFirestoreError(err, OperationType.GET, adminPath);
            } catch (formatted) {
              setAuthError(
                formatted instanceof Error ? formatted.message : 'Unable to verify admin access.',
              );
            }
          }
          adminAllowed = false;
        }
      }

      if (!isStillCurrent()) return;
      setIsAdmin(adminAllowed);
      setAdminChecked(true);

      if (!adminAllowed && user.emailVerified && user.email) {
        try {
          const access = await loadAuthorPortalAccessState(() => user.getIdToken(isRefresh));
          if (isStillCurrent()) {
            setAuthorProfile(access.author);
            setAccountProfile(access.accountProfile);
          }
        } catch (err) {
          if (isStillCurrent()) {
            setAuthError(err instanceof Error ? err.message : 'Unable to verify author access.');
          }
        }
      }

      if (isStillCurrent()) {
        setAuthorChecked(true);
      }
    };

    void verifyIdentity();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, identityRefreshNonce]);

  // 15-minute inactivity auto-logout protection for authenticated Administrators
  useEffect(() => {
    if (!authReady || !user || !adminChecked || !isAdmin || demoMode) return;

    let expiredTriggered = false;
    const expireAdminSession = () => {
      if (expiredTriggered) return;
      expiredTriggered = true;
      bumpSessionGeneration(null);
      clearLastActiveTs();
      const notice =
        'Admin session expired after 15 minutes of inactivity. Please sign in with Google again.';
      setSessionExpiredNotice(notice);
      setAuthError(notice);
      setIsAdmin(false);
      setAuthorProfile(null);
      void signOut(auth).catch(() => {
        // Handled by auth state listener
      });
    };

    const existingLastActive = readLastActiveTs();
    const now = Date.now();
    if (existingLastActive > 0 && now - existingLastActive >= ADMIN_INACTIVITY_LIMIT_MS) {
      expireAdminSession();
      return;
    }

    let lastRecorded = now;
    writeLastActiveTs(lastRecorded);

    const recordActivity = () => {
      const ts = Date.now();
      if (ts - lastRecorded < 4000) return;
      lastRecorded = ts;
      writeLastActiveTs(ts);
    };

    const checkTimeout = () => {
      const stored = readLastActiveTs() || lastRecorded;
      if (Date.now() - stored >= ADMIN_INACTIVITY_LIMIT_MS) {
        expireAdminSession();
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        const stored = readLastActiveTs() || lastRecorded;
        if (Date.now() - stored >= ADMIN_INACTIVITY_LIMIT_MS) {
          expireAdminSession();
        } else {
          lastRecorded = Date.now();
          writeLastActiveTs(lastRecorded);
        }
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'mousedown',
      'keydown',
      'scroll',
      'touchstart',
      'click',
    ];
    for (const evt of events) {
      window.addEventListener(evt, recordActivity, { passive: true });
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    const interval = window.setInterval(checkTimeout, 10_000);

    return () => {
      for (const evt of events) {
        window.removeEventListener(evt, recordActivity);
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(interval);
    };
  }, [authReady, user, adminChecked, isAdmin, demoMode]);

  const signInWithGoogle = async () => {
    if (isolatedPreview) return;
    setAuthError('');
    setSessionExpiredNotice('');
    setSigningIn(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
      writeLastActiveTs(Date.now());
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (!message.includes('popup-closed-by-user')) {
        setAuthError(message);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const signOutUser = async () => {
    bumpSessionGeneration(null);
    if (isolatedPreview) {
      setDemoMode(false);
      return;
    }
    setAuthError('');
    setSessionExpiredNotice('');
    clearLastActiveTs();
    // Immediately clear identity flags before awaiting network signOut
    setIsAdmin(false);
    setAuthorProfile(null);
    setAccountProfile(null);
    setDemoMode(false);
    try {
      await signOut(auth);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-out failed.');
    }
  };

  const refreshIdentity = () => {
    setIdentityRefreshNonce((n) => n + 1);
  };

  const derivedMode =
    user && !demoMode ? 'connected' : demoMode && syntheticPreviewAllowed ? 'preview' : 'disconnected';
  const sessionKey = buildSessionKey(derivedMode, user?.uid ?? null, sessionGeneration);

  return (
    <FirebaseContext.Provider
      value={{
        authReady,
        user,
        isAdmin,
        adminChecked,
        authorProfile,
        accountProfile,
        authorChecked,
        refreshIdentity,
        authError,
        sessionExpiredNotice,
        signingIn,
        demoMode,
        sessionGeneration,
        sessionKey,
        signInWithGoogle,
        signOutUser,
        enterDemoMode: () => {
          if (!syntheticPreviewAllowed || user) return;
          bumpSessionGeneration(null);
          setSessionExpiredNotice('');
          setDemoMode(true);
        },
        exitDemoMode: () => {
          bumpSessionGeneration(null);
          setDemoMode(false);
        },
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase() {
  const ctx = useContext(FirebaseContext);
  if (!ctx) throw new Error('useFirebase must be used inside FirebaseProvider');
  return ctx;
}
