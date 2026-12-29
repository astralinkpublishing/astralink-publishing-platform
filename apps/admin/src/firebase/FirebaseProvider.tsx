import { isolatedPreview, syntheticPreviewAllowed } from '../domain/preview';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  GoogleAuthProvider,
  RecaptchaVerifier,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import type { ConfirmationResult, User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, db, handleFirestoreError, OperationType } from './firebase';
import { loadAuthorPortalAccessState } from './authorPortalStore';
import { buildSessionKey } from '../domain/sessionGuard';
import { publishingApiUrl } from '../backend/publishingOperations';
import {
  isPublicAuthEmail,
  isSyntheticMobileEmail,
  mapFirebaseAuthError,
  mobileToAuthEmail,
  normalizeMobileDigits,
} from '../../../main/src/lib/authIdentifiers';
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
  signInWithEmailPassword: (email: string, password: string) => Promise<void>;
  sendStaffPasswordReset: (email: string) => Promise<void>;
  requestStaffEmailOtp: (email: string) => Promise<{ resendAfterSeconds: number }>;
  verifyStaffEmailOtp: (email: string, code: string) => Promise<void>;
  signInWithMobilePassword: (mobile: string, password: string) => Promise<void>;
  requestMobileSmsOtp: (mobile: string, recaptchaContainerId: string) => Promise<void>;
  verifyMobileSmsOtp: (code: string) => Promise<void>;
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
    // Storage unavailable
  }
}

function clearLastActiveTs() {
  try {
    localStorage.removeItem(ADMIN_LAST_ACTIVE_STORAGE_KEY);
  } catch {
    // Ignore storage clear errors
  }
}

function resolveOtpApiOrigin(): string {
  const base = publishingApiUrl()?.trim().replace(/\/+$/, '');
  return base || '';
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
  const smsConfirmationRef = useRef<ConfirmationResult | null>(null);
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);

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
      const isPhoneOrMobileIdentity =
        Boolean(user.phoneNumber) || isSyntheticMobileEmail(user.email);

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
              (user.emailVerified || isPhoneOrMobileIdentity) &&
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

  useEffect(() => {
    if (!authReady || !user || !adminChecked || !isAdmin || demoMode) return;

    let expiredTriggered = false;
    const expireAdminSession = () => {
      if (expiredTriggered) return;
      expiredTriggered = true;
      bumpSessionGeneration(null);
      clearLastActiveTs();
      const notice = 'Admin session expired after 15 minutes of inactivity. Please sign in again.';
      setSessionExpiredNotice(notice);
      setAuthError(notice);
      setIsAdmin(false);
      setAuthorProfile(null);
      void signOut(auth).catch(() => undefined);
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
        setAuthError(mapFirebaseAuthError(err, 'google'));
      }
    } finally {
      setSigningIn(false);
    }
  };

  const signInWithEmailPassword = async (email: string, password: string) => {
    if (isolatedPreview) return;
    const clean = email.trim().toLowerCase();
    if (!isPublicAuthEmail(clean)) {
      throw new Error('Enter a valid email address.');
    }
    if (!password) {
      throw new Error('Enter your password.');
    }
    setAuthError('');
    setSessionExpiredNotice('');
    setSigningIn(true);
    try {
      await signInWithEmailAndPassword(auth, clean, password);
      writeLastActiveTs(Date.now());
    } catch (err) {
      const msg = mapFirebaseAuthError(err, 'email');
      setAuthError(msg);
      throw new Error(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const sendStaffPasswordReset = async (email: string) => {
    if (isolatedPreview) return;
    const clean = email.trim().toLowerCase();
    if (!isPublicAuthEmail(clean)) {
      throw new Error('Enter a valid email address first.');
    }
    setAuthError('');
    await sendPasswordResetEmail(auth, clean);
  };

  const requestStaffEmailOtp = async (email: string) => {
    const clean = email.trim().toLowerCase();
    if (!isPublicAuthEmail(clean)) {
      throw new Error('Enter a valid email address.');
    }
    setAuthError('');
    const origin = resolveOtpApiOrigin();
    const res = await fetch(`${origin}/api/auth/email-otp/login/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: clean }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      resendAfterSeconds?: number;
      retryAfterSeconds?: number;
    };
    if (!res.ok) {
      throw new Error(body.error || 'Unable to send email OTP.');
    }
    return { resendAfterSeconds: body.resendAfterSeconds ?? body.retryAfterSeconds ?? 60 };
  };

  const verifyStaffEmailOtp = async (email: string, code: string) => {
    if (isolatedPreview) return;
    const clean = email.trim().toLowerCase();
    setAuthError('');
    setSessionExpiredNotice('');
    setSigningIn(true);
    try {
      const origin = resolveOtpApiOrigin();
      const res = await fetch(`${origin}/api/auth/email-otp/login/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: clean, code: code.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        customToken?: string;
      };
      if (!res.ok || !body.customToken) {
        throw new Error(body.error || 'Invalid verification code.');
      }
      await signInWithCustomToken(auth, body.customToken);
      writeLastActiveTs(Date.now());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'OTP verification failed.';
      setAuthError(msg);
      throw new Error(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const signInWithMobilePassword = async (mobile: string, password: string) => {
    if (isolatedPreview) return;
    const syntheticEmail = mobileToAuthEmail(mobile);
    if (!syntheticEmail) {
      throw new Error('Enter a valid 10-digit mobile number.');
    }
    if (!password) {
      throw new Error('Enter your password.');
    }
    setAuthError('');
    setSessionExpiredNotice('');
    setSigningIn(true);
    try {
      await signInWithEmailAndPassword(auth, syntheticEmail, password);
      writeLastActiveTs(Date.now());
    } catch (err) {
      const msg = mapFirebaseAuthError(err, 'mobile');
      setAuthError(msg);
      throw new Error(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const requestMobileSmsOtp = async (mobile: string, recaptchaContainerId: string) => {
    if (isolatedPreview) return;
    const digits = normalizeMobileDigits(mobile);
    if (!digits) {
      throw new Error('Enter a valid 10-digit mobile number.');
    }
    const e164 = `+${digits}`;
    setAuthError('');
    setSigningIn(true);
    try {
      if (recaptchaRef.current) {
        recaptchaRef.current.clear();
        recaptchaRef.current = null;
      }
      const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, { size: 'invisible' });
      recaptchaRef.current = verifier;
      smsConfirmationRef.current = await signInWithPhoneNumber(auth, e164, verifier);
    } catch (err) {
      if (recaptchaRef.current) {
        recaptchaRef.current.clear();
        recaptchaRef.current = null;
      }
      const code = (err as { code?: string })?.code ?? '';
      const msg =
        code === 'auth/operation-not-allowed' || code === 'auth/billing-not-enabled'
          ? 'SMS OTP is not enabled on Firebase yet. Use Mobile + Password, Email, or Google.'
          : err instanceof Error
            ? err.message
            : 'Unable to send SMS OTP.';
      setAuthError(msg);
      throw new Error(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const verifyMobileSmsOtp = async (code: string) => {
    if (isolatedPreview) return;
    const cleanCode = code.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      throw new Error('Enter the 6-digit SMS OTP.');
    }
    if (!smsConfirmationRef.current) {
      throw new Error('Request an SMS OTP first.');
    }
    setAuthError('');
    setSessionExpiredNotice('');
    setSigningIn(true);
    try {
      await smsConfirmationRef.current.confirm(cleanCode);
      smsConfirmationRef.current = null;
      writeLastActiveTs(Date.now());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Incorrect SMS verification code.';
      setAuthError(msg);
      throw new Error(msg);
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
        signInWithEmailPassword,
        sendStaffPasswordReset,
        requestStaffEmailOtp,
        verifyStaffEmailOtp,
        signInWithMobilePassword,
        requestMobileSmsOtp,
        verifyMobileSmsOtp,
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
