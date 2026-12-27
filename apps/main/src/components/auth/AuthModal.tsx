import { appleEnabled, privatePreview } from './LinkedSignIn';
import { AstralinkBusyIcon } from '../common/AstralinkLoader';
import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { isPublicAuthEmail } from '../../lib/authIdentifiers';
import './authExperience.css';

export const AUTH_LOGIN_ARTWORK_SRC = '/assets/identity/author-login-library.webp';
export const AUTH_HEADING = 'Let\u2019s Publish Something Beautiful';

export interface AuthCardProps {
  initialMode?: 'login' | 'register';
  initialMethod?: 'email' | 'mobile';
  reason?: string;
  onSuccess?: () => void;
  embedded?: boolean;
  headingId?: string;
  publishing?: boolean;
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.29v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.61H1.29a12 12 0 0 0 0 10.78l3.99-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44A11.52 11.52 0 0 0 12 0 12 12 0 0 0 1.29 6.61l3.99 3.1C6.23 6.87 8.88 4.76 12 4.76Z"
      />
    </svg>
  );
}

function AppleMark() {
  return (
    <svg className="fill-current" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43Zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45Z" />
    </svg>
  );
}

type Step = 'signin' | 'signup' | 'verify-otp' | 'reset';

const OTP_LENGTH = 6;

function firstStep(mode: AuthCardProps['initialMode']): Step {
  if (mode === 'register' && !privatePreview) return 'signup';
  return 'signin';
}

export const AuthCard: React.FC<AuthCardProps> = ({
  initialMode = 'login',
  reason,
  onSuccess,
  embedded,
  headingId,
  publishing,
}) => {
  const {
    signInWithEmail,
    requestEmailSignupOtp,
    verifyEmailSignupOtp,
    signInWithApple,
    signInWithGoogle,
    sendPasswordReset,
  } = useAuth();

  const [step, setStep] = useState<Step>(() => firstStep(initialMode));
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(() => Array(OTP_LENGTH).fill(''));
  const [wait, setWait] = useState(0);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const pending = useRef(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const id = useId();

  const Heading = embedded && !publishing ? 'h1' : 'h2';
  const address = email.trim().toLowerCase();
  const trimmedName = fullName.trim().replace(/\s+/g, ' ');
  const otpCode = otpDigits.join('');

  function go(next: Step, options?: { keepPassword?: boolean }) {
    setStep(next);
    setVisible(false);
    if (!options?.keepPassword) setPassword('');
    if (next !== 'verify-otp') setOtpDigits(Array(OTP_LENGTH).fill(''));
    setNotice('');
    setError('');
  }

  useEffect(() => {
    go(firstStep(initialMode));
  }, [initialMode]);

  useEffect(() => {
    if (step !== previousStep.current) {
      if (step === 'verify-otp') {
        otpRefs.current[0]?.focus();
      } else {
        titleRef.current?.focus();
      }
    }
    previousStep.current = step;
  }, [step]);

  useEffect(() => {
    if (!wait) return;
    const timer = window.setTimeout(() => setWait(wait - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  async function run(task: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to continue. Please try again.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function updateOtpDigit(index: number, raw: string) {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      setOtpDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }
    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, OTP_LENGTH).split('');
      setOtpDigits((prev) => {
        const next = [...prev];
        for (let i = 0; i < OTP_LENGTH; i++) {
          next[i] = chars[i] ?? '';
        }
        return next;
      });
      const focusIdx = Math.min(chars.length, OTP_LENGTH - 1);
      otpRefs.current[focusIdx]?.focus();
      return;
    }
    setOtpDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned;
      return next;
    });
    if (index < OTP_LENGTH - 1) {
      otpRefs.current[index + 1]?.focus();
    }
  }

  function handleOtpKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
      otpRefs.current[index + 1]?.focus();
    }
  }

  function handleOtpPaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (!pasted) return;
    e.preventDefault();
    const next = Array(OTP_LENGTH).fill('');
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setOtpDigits(next);
    otpRefs.current[Math.min(pasted.length, OTP_LENGTH - 1)]?.focus();
  }

  async function submit() {
    if (step === 'signin') {
      if (!isPublicAuthEmail(address)) throw new Error('Enter a valid email address.');
      await signInWithEmail(address, password);
      onSuccess?.();
      return;
    }
    if (step === 'signup') {
      if (trimmedName.length < 2) throw new Error('Enter your full name.');
      if (!isPublicAuthEmail(address)) throw new Error('Enter a valid email address.');
      if (password.length < 6) throw new Error('Choose a password with at least 6 characters.');
      const result = await requestEmailSignupOtp(trimmedName, address);
      setWait(result.resendAfterSeconds);
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      go('verify-otp', { keepPassword: true });
      return;
    }
    if (step === 'verify-otp') {
      if (otpCode.length !== OTP_LENGTH) {
        throw new Error('Enter all 6 digits from your verification email.');
      }
      await verifyEmailSignupOtp({
        fullName: trimmedName,
        email: address,
        password,
        code: otpCode,
      });
      onSuccess?.();
      return;
    }
    if (step === 'reset') {
      if (!isPublicAuthEmail(address)) throw new Error('Enter a valid email address.');
      await sendPasswordReset(address);
      setNotice('If an account exists for that email, a password reset link has been sent.');
    }
  }

  async function resendOtp() {
    if (wait > 0) return;
    const result = await requestEmailSignupOtp(trimmedName, address);
    setWait(result.resendAfterSeconds);
    setOtpDigits(Array(OTP_LENGTH).fill(''));
    setNotice('A new 6-digit verification code has been sent.');
    otpRefs.current[0]?.focus();
  }

  const socialButton = (provider: 'Google' | 'Apple') => (
    <button
      type="button"
      className="auth-provider"
      disabled={busy || privatePreview}
      onClick={() =>
        void run(async () => {
          await (provider === 'Google' ? signInWithGoogle() : signInWithApple());
          onSuccess?.();
        })
      }
    >
      {provider === 'Google' ? <GoogleMark /> : <AppleMark />}
      Continue with {provider}
    </button>
  );

  const isAuthEntry = step === 'signin' || step === 'signup';
  const headingText =
    step === 'verify-otp'
      ? 'Verify your email'
      : step === 'reset'
        ? 'Reset your password'
        : AUTH_HEADING;

  const subtitleText =
    step === 'verify-otp'
      ? `Enter the 6-digit code sent to ${address}`
      : step === 'reset'
        ? 'Enter your email address and we will send a reset link.'
        : reason || 'Sign in or create your author account to continue.';

  return (
    <div
      className="astral-auth-experience"
      data-auth-step={step}
      data-auth-registering={step === 'signup' || step === 'verify-otp' ? 'true' : 'false'}
    >
      <Heading tabIndex={-1} ref={titleRef} id={headingId || `${id}-title`}>
        {headingText}
      </Heading>
      <p className="astral-auth-subtitle">{subtitleText}</p>

      {isAuthEntry && !privatePreview && (
        <div className="auth-tabs" role="tablist" aria-label="Account access">
          <button
            type="button"
            role="tab"
            className="auth-tab"
            aria-selected={step === 'signin'}
            disabled={busy}
            onClick={() => go('signin')}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            className="auth-tab"
            aria-selected={step === 'signup'}
            disabled={busy}
            onClick={() => go('signup')}
          >
            Create account
          </button>
        </div>
      )}

      {isAuthEntry && (
        <>
          <div className="auth-providers">
            {socialButton('Google')}
            {appleEnabled && socialButton('Apple')}
          </div>
          <div className="auth-divider">or continue with email</div>
        </>
      )}

      <form key={step} aria-busy={busy} onSubmit={(e) => { e.preventDefault(); void run(submit); }}>
        {step === 'signup' && (
          <label htmlFor={`${id}-full-name`}>
            Full name
            <input
              id={`${id}-full-name`}
              required
              type="text"
              name="fullName"
              placeholder="Your legal name"
              autoComplete="name"
              maxLength={120}
              value={fullName}
              disabled={busy}
              onChange={(e) => setFullName(e.target.value)}
            />
          </label>
        )}

        {(step === 'signin' || step === 'signup' || step === 'reset') && (
          <label htmlFor={`${id}-email`}>
            Email address
            <input
              id={`${id}-email`}
              required
              type="email"
              name="email"
              placeholder="you@example.com"
              autoComplete="email"
              maxLength={254}
              value={email}
              disabled={busy}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
        )}

        {(step === 'signin' || step === 'signup') && (
          <div>
            <div className="auth-field-header">
              <label htmlFor={`${id}-password`}>Password</label>
              {step === 'signin' && (
                <button
                  type="button"
                  className="auth-link"
                  disabled={busy}
                  onClick={() => go('reset')}
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div className="auth-password">
              <input
                id={`${id}-password`}
                required
                type={visible ? 'text' : 'password'}
                name="password"
                minLength={6}
                placeholder={step === 'signup' ? 'Create a password' : 'Enter your password'}
                autoComplete={step === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                disabled={busy}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                aria-label={visible ? 'Hide password' : 'Show password'}
                onClick={() => setVisible((prev) => !prev)}
              >
                {visible ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {step === 'signup' && (
              <p className="auth-hint">At least 6 characters. We will email a 6-digit code to verify your address.</p>
            )}
          </div>
        )}

        {step === 'verify-otp' && (
          <div>
            <span className="sr-only">6-digit verification code</span>
            <div className="auth-otp-grid" role="group" aria-label="6-digit verification code">
              {otpDigits.map((digit, index) => (
                <input
                  key={index}
                  ref={(el) => {
                    otpRefs.current[index] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  autoComplete={index === 0 ? 'one-time-code' : 'off'}
                  pattern="[0-9]*"
                  maxLength={6}
                  aria-label={`Digit ${index + 1} of ${OTP_LENGTH}`}
                  className="auth-otp-digit"
                  value={digit}
                  disabled={busy}
                  onChange={(e) => updateOtpDigit(index, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(index, e)}
                  onPaste={handleOtpPaste}
                />
              ))}
            </div>
          </div>
        )}

        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}

        <button
          className="auth-primary"
          type="submit"
          disabled={busy || (step === 'verify-otp' && otpCode.length !== OTP_LENGTH)}
        >
          {busy && <AstralinkBusyIcon />}
          {step === 'signin'
            ? 'Sign in'
            : step === 'signup'
              ? 'Send verification code'
              : step === 'verify-otp'
                ? 'Verify & create account'
                : 'Send reset link'}
        </button>
      </form>

      {step === 'verify-otp' && (
        <div className="auth-meta-row">
          <button
            type="button"
            className="auth-link auth-link-muted"
            disabled={busy}
            onClick={() => go('signup', { keepPassword: true })}
          >
            <span className="inline-flex items-center gap-1">
              <ArrowLeft size={14} aria-hidden="true" />
              Edit details
            </span>
          </button>
          <button
            type="button"
            className="auth-link"
            disabled={busy || wait > 0}
            onClick={() => void run(resendOtp)}
          >
            {wait > 0 ? `Resend in ${wait}s` : 'Resend code'}
          </button>
        </div>
      )}

      {step === 'reset' && (
        <div>
          <button
            type="button"
            className="auth-link auth-back"
            disabled={busy}
            onClick={() => go('signin')}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            Back to sign in
          </button>
        </div>
      )}

      {publishing && (
        <p className="auth-inline-legal">
          <a href="/terms">Terms &amp; Conditions</a> · <a href="/privacy">Privacy Policy</a>
        </p>
      )}
    </div>
  );
};

export interface AuthSplitShellProps {
  onBack?: () => void;
  backLabel?: string;
  children: React.ReactNode;
}

export const AuthSplitShell: React.FC<AuthSplitShellProps> = ({
  onBack,
  backLabel = 'Back',
  children,
}) => (
  <div className="astral-auth-split">
    <div className="astral-auth-split-left">
      <div className="astral-auth-topbar">
        <a
          href="/"
          className="astral-auth-brand"
          onClick={(e) => {
            if (!onBack) return;
            e.preventDefault();
            onBack();
          }}
          aria-label="Astralink Publishing home"
        >
          <img
            src="/assets/identity/astralink-horizontal.svg"
            alt="Astralink Publishing"
            width={168}
            height={34}
          />
        </a>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Return to previous page"
            className="astral-auth-back-nav"
          >
            <ArrowLeft size={15} aria-hidden="true" />
            {backLabel}
          </button>
        )}
      </div>

      <div className="astral-auth-mobile-banner" aria-hidden="true">
        <img
          src={AUTH_LOGIN_ARTWORK_SRC}
          alt=""
          width={1122}
          height={1402}
          decoding="async"
        />
      </div>

      <main className="astral-auth-center">{children}</main>

      <footer className="astral-auth-legal">
        <a href="/terms">Terms &amp; Conditions</a>
        <span aria-hidden="true"> · </span>
        <a href="/privacy">Privacy Policy</a>
      </footer>
    </div>

    <aside className="astral-auth-split-right" aria-hidden="true">
      <div className="astral-auth-art-frame">
        <img
          src={AUTH_LOGIN_ARTWORK_SRC}
          alt=""
          width={1122}
          height={1402}
          loading="eager"
          decoding="async"
        />
      </div>
    </aside>
  </div>
);

// Full-page sign-in for contextual requests; keep the initiating journey mounted in App.
export const AuthPage: React.FC = () => {
  const { authModalOpen, authModalOptions, closeAuthModal } = useAuth();
  const shellRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!authModalOpen) return;
    window.scrollTo({ top: 0, behavior: 'auto' });
    shellRef.current?.querySelector<HTMLHeadingElement>('h1')?.focus({ preventScroll: true });
  }, [authModalOpen]);

  if (!authModalOpen) return null;
  return (
    <div ref={shellRef} className="flex flex-1 flex-col">
      <AuthSplitShell onBack={closeAuthModal} backLabel="Back">
        <AuthCard
          embedded
          initialMode={authModalOptions.initialMode || 'login'}
          initialMethod={authModalOptions.initialMethod || 'email'}
          reason={authModalOptions.reason}
        />
      </AuthSplitShell>
    </div>
  );
};
