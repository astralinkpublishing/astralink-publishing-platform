import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  GoogleAuthProvider,
  OAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  onSnapshot,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  extractMobileDigitsFromAuthEmail,
  formatDisplayPhone,
  isSyntheticMobileEmail,
  isValidEmailAddress,
  isPublicAuthEmail,
  isUnknownResetAccount,
  mapFirebaseAuthError,
  mobileToAuthEmail,
} from '../lib/authIdentifiers';
import {
  ensureUserProfileDocument,
  updateUserProfileDocument,
  type UserAuthMethod,
  type UserProfile,
} from '../services/userOrdersService';

export interface AuthModalOptions {
  initialMode?: 'login' | 'register';
  initialMethod?: 'email' | 'mobile';
  reason?: string;
  onSuccess?: () => void;
}

interface AuthContextValue {
  user: User | null;
  userProfile: UserProfile | null;
  authReady: boolean;
  authModalOpen: boolean;
  authModalOptions: AuthModalOptions;
  openAuthModal: (options?: AuthModalOptions) => void;
  closeAuthModal: () => void;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  requestEmailSignupOtp: (fullName: string, email: string) => Promise<{ expiresInMinutes: number; resendAfterSeconds: number }>;
  verifyEmailSignupOtp: (input: { fullName: string; email: string; password: string; code: string }) => Promise<void>;
  signInWithMobile: (mobile: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  completePhoneLogin: () => void;
  signInWithApple: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  updateProfileDetails: (updates: {
    displayName?: string;
    email?: string;
    phone?: string;
    whatsapp?: string;
    penName?: string;
    billingAddress?: string;
    gstin?: string;
  }) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function deriveAuthMethod(user: User): UserAuthMethod {
  if (isSyntheticMobileEmail(user.email) || (!user.email && user.phoneNumber)) return 'mobile';
  const hasGoogle = user.providerData?.some((p) => p.providerId === 'google.com');
  if (hasGoogle) return 'google';
  const hasApple = user.providerData?.some((p) => p.providerId === 'apple.com');
  if (hasApple) return 'apple';
  return 'email';
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalOptions, setAuthModalOptions] = useState<AuthModalOptions>({});
  const pendingSuccessCallbackRef = useRef<(() => void) | undefined>(undefined);
  const activeUidRef = useRef<string | null>(null);

  const completePendingCallback = useCallback(() => {
    setAuthModalOpen(false);
    const cb = pendingSuccessCallbackRef.current;
    pendingSuccessCallbackRef.current = undefined;
    if (cb) {
      setTimeout(cb, 60);
    }
  }, []);

  const openAuthModal = useCallback((options: AuthModalOptions = {}) => {
    pendingSuccessCallbackRef.current = options.onSuccess;
    setAuthModalOptions(options);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    pendingSuccessCallbackRef.current = undefined;
    setAuthModalOpen(false);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      const nextUid = firebaseUser?.uid ?? null;
      if (activeUidRef.current !== nextUid) {
        activeUidRef.current = nextUid;
        setUserProfile(null);
      }
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setUserProfile(null);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;

    const method = deriveAuthMethod(user);
    const extractedDigits = extractMobileDigitsFromAuthEmail(user.email);
    const realEmail = isSyntheticMobileEmail(user.email) ? undefined : (user.email || undefined);
    const fallbackPhone = extractedDigits ? formatDisplayPhone(extractedDigits) : (user.phoneNumber || undefined);
    const resolvedDisplayName =
      user.displayName || realEmail?.split('@')[0] || 'Astralink Member';

    void ensureUserProfileDocument({
      uid: user.uid,
      authMethod: method,
      displayName: resolvedDisplayName,
      email: realEmail,
      phone: fallbackPhone,
      photoURL: user.photoURL || undefined,
    }).catch(() => {});

    const profilePath = `users/${user.uid}`;
    const unsubProfile = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (activeUidRef.current !== user.uid) return;
        if (snap.exists()) {
          setUserProfile(snap.data() as UserProfile);
        } else {
          setUserProfile({
            uid: user.uid,
            authMethod: method,
            displayName: user.displayName || realEmail?.split('@')[0] || 'Astralink Member',
            email: realEmail,
            phone: fallbackPhone,
            photoURL: user.photoURL || undefined,
          });
        }
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, profilePath);
        } catch {
          // Logged in handleFirestoreError
        }
      },
    );

    return () => {
      unsubProfile();
    };
  }, [authReady, user]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      const cleaned = email.trim().toLowerCase();
      if (!isValidEmailAddress(cleaned)) {
        throw new Error('Please enter a valid email address.');
      }
      if (!password || password.length < 6) {
        throw new Error('Please enter your password (at least 6 characters).');
      }
      try {
        await signInWithEmailAndPassword(auth, cleaned, password);
        completePendingCallback();
      } catch (err) {
        throw new Error(mapFirebaseAuthError(err, 'email'));
      }
    },
    [completePendingCallback],
  );

  const requestEmailSignupOtp = useCallback(async (fullName: string, email: string) => {
    const cleanedName = fullName.trim().replace(/\s+/g, ' ');
    const cleanedEmail = email.trim().toLowerCase();
    if (cleanedName.length < 2) {
      throw new Error('Please enter your full name.');
    }
    if (!isPublicAuthEmail(cleanedEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    let response: Response;
    try {
      response = await fetch('/api/auth/email-otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: cleanedName, email: cleanedEmail }),
      });
    } catch {
      throw new Error('Unable to reach the verification service. Please check your connection and try again.');
    }
    const payload = (await response.json().catch(() => null)) as {
      error?: string;
      expiresInMinutes?: number;
      resendAfterSeconds?: number;
    } | null;
    if (!response.ok) {
      throw new Error(payload?.error || 'Could not send a verification code. Please try again.');
    }
    return {
      expiresInMinutes: payload?.expiresInMinutes ?? 10,
      resendAfterSeconds: payload?.resendAfterSeconds ?? 60,
    };
  }, []);

  const verifyEmailSignupOtp = useCallback(
    async (input: { fullName: string; email: string; password: string; code: string }) => {
      const cleanedName = input.fullName.trim().replace(/\s+/g, ' ');
      const cleanedEmail = input.email.trim().toLowerCase();
      const cleanedCode = input.code.replace(/\D/g, '').slice(0, 6);
      if (cleanedName.length < 2) {
        throw new Error('Please enter your full name.');
      }
      if (!isPublicAuthEmail(cleanedEmail)) {
        throw new Error('Please enter a valid email address.');
      }
      if (!input.password || input.password.length < 6) {
        throw new Error('Please choose a password (at least 6 characters).');
      }
      if (cleanedCode.length !== 6) {
        throw new Error('Enter the 6-digit verification code sent to your email.');
      }
      let response: Response;
      try {
        response = await fetch('/api/auth/email-otp/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: cleanedName,
            email: cleanedEmail,
            password: input.password,
            code: cleanedCode,
          }),
        });
      } catch {
        throw new Error('Unable to reach the verification service. Please check your connection and try again.');
      }
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        throw new Error(payload?.error || 'Verification failed. Please check the code and try again.');
      }
      try {
        const credential = await signInWithEmailAndPassword(auth, cleanedEmail, input.password);
        await ensureUserProfileDocument({
          uid: credential.user.uid,
          authMethod: 'email',
          displayName: cleanedName,
          email: cleanedEmail,
        }).catch(() => {});
        completePendingCallback();
      } catch (err) {
        throw new Error(mapFirebaseAuthError(err, 'email'));
      }
    },
    [completePendingCallback],
  );

  const signInWithMobile = useCallback(
    async (mobile: string, password: string) => {
      const authEmail = mobileToAuthEmail(mobile);
      if (!authEmail) {
        throw new Error('Please enter a valid 10-digit mobile number.');
      }
      if (!password || password.length < 6) {
        throw new Error('Please enter your password (at least 6 characters).');
      }
      try {
        await signInWithEmailAndPassword(auth, authEmail, password);
        completePendingCallback();
      } catch (err) {
        throw new Error(mapFirebaseAuthError(err, 'mobile'));
      }
    },
    [completePendingCallback],
  );

  const signInWithApple = useCallback(async () => {
    const provider = new OAuthProvider('apple.com');
    provider.addScope('email');
    provider.addScope('name');
    try {
      const credential = await signInWithPopup(auth, provider);
      await ensureUserProfileDocument({
        uid: credential.user.uid,
        authMethod: 'apple',
        displayName:
          credential.user.displayName ||
          credential.user.email?.split('@')[0] ||
          'Astralink Member',
        email: credential.user.email || undefined,
        phone: credential.user.phoneNumber || undefined,
        photoURL: credential.user.photoURL || undefined,
      }).catch(() => {});
      completePendingCallback();
    } catch {
      throw new Error('Apple sign-in could not be completed. Please try again or use another sign-in method.');
    }
  }, [completePendingCallback]);

  const signInWithGoogle = useCallback(async () => {
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const credential = await signInWithPopup(auth, provider);
      await ensureUserProfileDocument({
        uid: credential.user.uid,
        authMethod: 'google',
        displayName: credential.user.displayName || credential.user.email?.split('@')[0] || 'Astralink Member',
        email: credential.user.email || undefined,
        phone: credential.user.phoneNumber || undefined,
        photoURL: credential.user.photoURL || undefined,
      });
      completePendingCallback();
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err, 'google'));
    }
  }, [completePendingCallback]);

  const sendPasswordReset = useCallback(async (email: string) => {
    const cleaned = email.trim().toLowerCase();
    if (!isPublicAuthEmail(cleaned)) {
      throw new Error('Please enter the email address associated with your account.');
    }
    try {
      await sendPasswordResetEmail(auth, cleaned);
    } catch (err) {
      if (isUnknownResetAccount(err)) return;
      throw new Error(mapFirebaseAuthError(err, 'email'));
    }
  }, []);

  const signOut = useCallback(async () => {
    await firebaseSignOut(auth);
  }, []);

  const updateProfileDetails = useCallback(
    async (updates: {
      displayName?: string;
      email?: string;
      phone?: string;
      whatsapp?: string;
      penName?: string;
      billingAddress?: string;
      gstin?: string;
    }) => {
      if (!user) throw new Error('Please sign in first.');
      if (updates.displayName?.trim() && updates.displayName.trim() !== user.displayName) {
        try {
          await updateProfile(user, { displayName: updates.displayName.trim().slice(0, 120) });
        } catch {
          // Continue saving Firestore profile
        }
      }
      await updateUserProfileDocument(user.uid, updates);
    },
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      userProfile,
      authReady,
      authModalOpen,
      authModalOptions,
      openAuthModal,
      closeAuthModal,
      signInWithEmail,
      requestEmailSignupOtp,
      verifyEmailSignupOtp,
      signInWithMobile,
      signInWithGoogle,
      signInWithApple,
      completePhoneLogin: completePendingCallback,
      sendPasswordReset,
      signOut,
      updateProfileDetails,
    }),
    [
      user,
      userProfile,
      authReady,
      authModalOpen,
      authModalOptions,
      openAuthModal,
      closeAuthModal,
      signInWithEmail,
      requestEmailSignupOtp,
      verifyEmailSignupOtp,
      signInWithMobile,
      signInWithGoogle,
      signInWithApple,
      completePendingCallback,
      sendPasswordReset,
      signOut,
      updateProfileDetails,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
