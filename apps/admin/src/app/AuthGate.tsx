import { AstralinkBusyIcon } from '../../../main/src/components/common/AstralinkLoader';
import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  LogOut,
  Mail,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { isolatedPreview, syntheticPreviewAllowed } from '../domain/preview';

function GoogleMark() {
  return (
    <svg className="size-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15a7.2 7.2 0 0 1-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.61H1.29a12 12 0 0 0 0 10.78l3.99-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44A11.52 11.52 0 0 0 12 0 12 12 0 0 0 1.29 6.61l3.99 3.1A7.14 7.14 0 0 1 12 4.76Z"
      />
    </svg>
  );
}

function ResilientAstralinkLogo() {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const candidates = [
    `${normalizedBase}brand/astralink-signin-vertical.svg`,
    `${normalizedBase}brand/astralink-horizontal.svg`,
    '/admin/brand/astralink-horizontal.svg',
    '/brand/astralink-horizontal.svg',
  ];
  const [idx, setIdx] = useState(0);

  if (idx < candidates.length) {
    return (
      <img
        src={candidates[idx]}
        alt="Astralink Publishing"
        className="mx-auto block h-20 w-auto max-w-[220px] object-contain"
        onError={() => setIdx((prev) => prev + 1)}
      />
    );
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-[#0A2A66] to-[#163E8F] text-white shadow-md ring-2 ring-[#CE6C2F]/30">
        <svg viewBox="0 0 36 36" className="size-8" aria-hidden="true">
          <path
            d="M18 4L6 30h5.4l2.7-6.2h7.8L24.6 30H30L18 4Zm-2.1 15.2L18 14l2.1 5.2h-4.2Z"
            fill="#FFFFFF"
          />
          <circle cx="18" cy="7" r="2.5" fill="#E99E65" />
        </svg>
      </div>
      <span className="font-serif text-xl font-bold tracking-tight text-[#0A2A66]">
        Astralink Publishing
      </span>
    </div>
  );
}

interface AuthGateFrameProps {
  theme: 'classic' | 'website';
  motion?: 'enhanced' | 'reduced';
  kicker?: string;
  title: string;
  subtitle?: string;
  ariaLabel?: string;
  children: React.ReactNode;
}

export function AuthGateFrame({
  theme,
  motion = 'enhanced',
  kicker = 'Admin workspace',
  title,
  subtitle,
  ariaLabel,
  children,
}: AuthGateFrameProps) {
  const [infoNotice, setInfoNotice] = useState<'help' | 'terms' | 'privacy' | null>(null);

  return (
    <main className="auth-gate" data-theme={theme} data-motion={motion} aria-label={ariaLabel}>
      <header className="auth-screen-top">
        <span className="inline-flex items-center gap-2 text-[12px] font-semibold tracking-[0.06em] uppercase text-[#53647C]">
          <ShieldCheck className="size-4 text-[#0A2A66]" aria-hidden="true" />
          <span>Astralink Publishing</span>
        </span>
        <button
          type="button"
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-[#0A2A66] hover:bg-[#EFF3F9]"
          aria-expanded={infoNotice === 'help'}
          onClick={() => setInfoNotice((cur) => (cur === 'help' ? null : 'help'))}
        >
          <HelpCircle className="size-4" aria-hidden="true" />
          <span>Help</span>
        </button>
      </header>

      <div className="auth-screen-main">
        <div className="auth-screen-wrap">
          <div className="mx-auto mb-4 flex flex-col items-center justify-center gap-2">
            <ResilientAstralinkLogo />
            <span className="rounded-full border border-[#DCE4EF] bg-[#EEF3FB] px-3 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#0A2A66]">
              {kicker}
            </span>
          </div>

          <h1 className="auth-screen-title">{title}</h1>
          {subtitle && <p className="auth-screen-sub">{subtitle}</p>}

          <section
            className="auth-screen-card shadow-[0_12px_36px_-14px_rgba(10,42,102,0.14)]"
            aria-label={title}
          >
            {infoNotice && (
              <div
                role="status"
                className="mb-4 rounded-[12px] border border-[#E2E6EC] bg-[#F5F7FA] px-3.5 py-2.5 text-[12px] leading-relaxed text-[#53647C]"
              >
                {infoNotice === 'help'
                  ? 'Sign in using your approved staff email, mobile number, or Google account.'
                  : infoNotice === 'terms'
                    ? 'Use of Astralink Admin is governed by Astralink Publishing operational and confidentiality terms.'
                    : 'Access logs and publishing records are handled under Astralink Publishing privacy and security controls.'}
              </div>
            )}
            {children}
          </section>
        </div>
      </div>

      <footer className="auth-screen-foot">
        <button
          type="button"
          className="hover:text-[#0A2A66] hover:underline"
          onClick={() => setInfoNotice((cur) => (cur === 'terms' ? null : 'terms'))}
        >
          Terms &amp; Conditions
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          className="hover:text-[#0A2A66] hover:underline"
          onClick={() => setInfoNotice((cur) => (cur === 'privacy' ? null : 'privacy'))}
        >
          Privacy Policy
        </button>
        <span aria-hidden="true">·</span>
        <span>Astralink Publishing</span>
      </footer>
    </main>
  );
}

export interface StaffSignInGateProps {
  theme: 'classic' | 'website';
  motion: 'enhanced' | 'reduced';
  switchAccount?: boolean;
  signingIn: boolean;
  errorMessage?: string;
  onSignInWithGoogle: () => void;
  onSignInWithEmailPassword?: (email: string, password: string) => Promise<void>;
  onSendPasswordReset?: (email: string) => Promise<void>;
  onRequestEmailOtp?: (email: string) => Promise<{ resendAfterSeconds: number }>;
  onVerifyEmailOtp?: (email: string, code: string) => Promise<void>;
  onSignInWithMobilePassword?: (mobile: string, password: string) => Promise<void>;
  onRequestMobileOtp?: (mobile: string, recaptchaContainerId: string) => Promise<void>;
  onVerifyMobileOtp?: (code: string) => Promise<void>;
  onEnterAdminPreview: () => void;
  onEnterAuthorPreview: () => void;
  onEnterBookstorePreview: () => void;
}

export function StaffSignInGate({
  switchAccount = false,
  theme,
  motion,
  signingIn,
  errorMessage,
  onSignInWithGoogle,
  onSignInWithEmailPassword,
  onSendPasswordReset,
  onRequestEmailOtp,
  onVerifyEmailOtp,
  onSignInWithMobilePassword,
  onRequestMobileOtp,
  onVerifyMobileOtp,
  onEnterAdminPreview,
  onEnterAuthorPreview,
  onEnterBookstorePreview,
}: StaffSignInGateProps) {
  const uid = useId();
  const recaptchaId = `admin-recaptcha-${uid.replace(/[^a-zA-Z0-9]/g, '')}`;

  const [channel, setChannel] = useState<'email' | 'mobile'>('email');
  const [credentialMode, setCredentialMode] = useState<'password' | 'otp'>('password');

  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [localBusy, setLocalBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const [localNotice, setLocalNotice] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  function resetFeedback(clearOtp = false) {
    setLocalError('');
    setLocalNotice('');
    if (clearOtp) {
      setOtpSent(false);
      setOtpCode('');
    }
  }

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    if (signingIn || localBusy) return;
    setLocalError('');
    setLocalNotice('');
    setLocalBusy(true);
    try {
      if (channel === 'email') {
        if (credentialMode === 'password') {
          if (!onSignInWithEmailPassword) throw new Error('Email sign-in unavailable.');
          await onSignInWithEmailPassword(email, password);
        } else if (!otpSent) {
          if (!onRequestEmailOtp) throw new Error('Email OTP unavailable.');
          const res = await onRequestEmailOtp(email);
          setOtpSent(true);
          setCooldown(res.resendAfterSeconds || 60);
          setLocalNotice('6-digit verification code sent to your email.');
        } else {
          if (!onVerifyEmailOtp) throw new Error('Email OTP verification unavailable.');
          await onVerifyEmailOtp(email, otpCode);
        }
      } else {
        if (credentialMode === 'password') {
          if (!onSignInWithMobilePassword) throw new Error('Mobile sign-in unavailable.');
          await onSignInWithMobilePassword(mobile, password);
        } else if (!otpSent) {
          if (!onRequestMobileOtp) throw new Error('Mobile OTP unavailable.');
          await onRequestMobileOtp(mobile, recaptchaId);
          setOtpSent(true);
          setCooldown(60);
          setLocalNotice('6-digit SMS OTP sent to your mobile number.');
        } else {
          if (!onVerifyMobileOtp) throw new Error('Mobile OTP verification unavailable.');
          await onVerifyMobileOtp(otpCode);
        }
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLocalBusy(false);
    }
  }

  async function handleForgotPassword() {
    if (!onSendPasswordReset || localBusy || signingIn) return;
    setLocalError('');
    setLocalNotice('');
    if (!email.trim()) {
      setLocalError('Enter your staff email address above first.');
      return;
    }
    setLocalBusy(true);
    try {
      await onSendPasswordReset(email);
      setLocalNotice('If an account exists for that email, a password reset link has been sent.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      setLocalBusy(false);
    }
  }

  const busy = signingIn || localBusy;
  const activeError = localError || errorMessage;
  const inputCls =
    'w-full min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-[14px] text-[#0F172A] placeholder:text-[#94A3B8] transition focus:border-[#0A2A66] focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/15 disabled:bg-[#F8FAFC]';

  return (
    <AuthGateFrame
      theme={theme}
      motion={motion}
      kicker="Admin workspace"
      title={isolatedPreview ? 'Astralink PPMS demo' : 'Staff sign-in'}
      subtitle={
        isolatedPreview
          ? 'Explore workspaces with synthetic records. Changes reset on reload.'
          : switchAccount
            ? 'This account has no staff access. Sign in with an approved staff account.'
            : 'Sign in with Email, Mobile, or your authorized Google account.'
      }
    >
      <div className="space-y-4">
        <div id={recaptchaId} />

        {activeError && (
          <p
            role="alert"
            className="rounded-xl border border-[#F2C6C6] bg-[#FDF0F0] px-3.5 py-2.5 text-[12.5px] font-medium text-[#9E2222]"
          >
            {activeError}
          </p>
        )}

        {localNotice && (
          <p
            role="status"
            className="rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-3.5 py-2.5 text-[12.5px] font-medium text-[#166534]"
          >
            {localNotice}
          </p>
        )}

        {!isolatedPreview && (
          <>
            <div
              role="tablist"
              aria-label="Sign-in method"
              className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#F1F5F9] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={channel === 'email'}
                disabled={busy}
                onClick={() => {
                  setChannel('email');
                  resetFeedback(true);
                }}
                className={`inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg text-[13px] font-semibold transition cursor-pointer ${
                  channel === 'email'
                    ? 'bg-white text-[#0A2A66] shadow-sm'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                <Mail className="size-4" />
                <span>Email</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={channel === 'mobile'}
                disabled={busy}
                onClick={() => {
                  setChannel('mobile');
                  resetFeedback(true);
                }}
                className={`inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg text-[13px] font-semibold transition cursor-pointer ${
                  channel === 'mobile'
                    ? 'bg-white text-[#0A2A66] shadow-sm'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                <Smartphone className="size-4" />
                <span>Mobile</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[#64748B]">
                {channel === 'email' ? 'Email authentication' : 'Mobile authentication'}
              </span>
              <div className="inline-flex rounded-lg border border-[#DCE4EF] bg-[#F8FAFC] p-0.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setCredentialMode('password');
                    resetFeedback(true);
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition cursor-pointer ${
                    credentialMode === 'password'
                      ? 'bg-[#0A2A66] text-white'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  Password
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setCredentialMode('otp');
                    resetFeedback(true);
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition cursor-pointer ${
                    credentialMode === 'otp'
                      ? 'bg-[#0A2A66] text-white'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  6-Digit OTP
                </button>
              </div>
            </div>

            <form onSubmit={(e) => void handleFormSubmit(e)} className="space-y-3.5">
              {channel === 'email' ? (
                <label className="block space-y-1.5">
                  <span className="block text-[12.5px] font-semibold text-[#334155]">
                    Staff Email Address
                  </span>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    disabled={busy || otpSent}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="staff@astralink.in"
                    className={inputCls}
                  />
                </label>
              ) : (
                <label className="block space-y-1.5">
                  <span className="block text-[12.5px] font-semibold text-[#334155]">
                    Mobile Number
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex min-h-[44px] items-center rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-[13.5px] font-semibold text-[#334155]">
                      +91
                    </span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      required
                      maxLength={10}
                      disabled={busy || otpSent}
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      placeholder="98XXXXXXXX"
                      className={inputCls}
                    />
                  </div>
                </label>
              )}

              {credentialMode === 'password' ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor={`${uid}-pwd`}
                      className="text-[12.5px] font-semibold text-[#334155]"
                    >
                      Password
                    </label>
                    {channel === 'email' && onSendPasswordReset && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleForgotPassword()}
                        className="text-[12px] font-semibold text-[#0A2A66] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id={`${uid}-pwd`}
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      disabled={busy}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className={`${inputCls} pr-10`}
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#64748B] hover:text-[#0A2A66]"
                    >
                      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                </div>
              ) : (
                otpSent && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor={`${uid}-otp`}
                        className="text-[12.5px] font-semibold text-[#334155]"
                      >
                        Enter 6-Digit OTP
                      </label>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => resetFeedback(true)}
                        className="text-[12px] font-semibold text-[#0A2A66] hover:underline"
                      >
                        Change {channel === 'email' ? 'email' : 'number'}
                      </button>
                    </div>
                    <input
                      id={`${uid}-otp`}
                      type="text"
                      inputMode="numeric"
                      pattern="\d{6}"
                      maxLength={6}
                      required
                      autoFocus
                      disabled={busy}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="• • • • • •"
                      className={`${inputCls} text-center font-mono text-lg tracking-[0.35em]`}
                    />
                    {cooldown > 0 && (
                      <p className="text-right text-[11.5px] text-[#64748B] tabular-nums">
                        Resend available in {cooldown}s
                      </p>
                    )}
                  </div>
                )
              )}

              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0A2A66] px-4 py-2.5 text-[14px] font-semibold text-white shadow-sm transition hover:bg-[#14377A] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
              >
                {busy ? <AstralinkBusyIcon /> : <KeyRound className="size-4" />}
                <span>
                  {credentialMode === 'password'
                    ? `Sign in with ${channel === 'email' ? 'Email' : 'Mobile'}`
                    : otpSent
                      ? 'Verify OTP & Sign in'
                      : `Send 6-Digit ${channel === 'email' ? 'Email' : 'SMS'} OTP`}
                </span>
              </button>
            </form>

            <div className="flex items-center gap-3 py-0.5 text-[11.5px] font-medium uppercase tracking-wider text-[#94A3B8]">
              <span className="h-px flex-1 bg-[#E2E8F0]" />
              <span>or</span>
              <span className="h-px flex-1 bg-[#E2E8F0]" />
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={onSignInWithGoogle}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl border border-[#CBD5E1] bg-white px-4 py-2.5 text-[14px] font-semibold text-[#1E293B] transition hover:border-[#94A3B8] hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
            >
              {signingIn && !localBusy ? <AstralinkBusyIcon /> : <GoogleMark />}
              <span>{switchAccount ? 'Switch Google account' : 'Continue with Google'}</span>
            </button>
          </>
        )}

        {switchAccount && (
          <a
            href="/account"
            className="flex min-h-[40px] items-center justify-center rounded-lg text-sm font-semibold text-[#0A2A66] hover:underline"
          >
            Back to My Account
          </a>
        )}

        {syntheticPreviewAllowed && (
          <>
            {!isolatedPreview && (
              <div className="flex items-center gap-3 py-1 text-[12px] text-[#53647C]">
                <span className="h-px flex-1 bg-[#E2E6EC]" />
                <span>Offline preview</span>
                <span className="h-px flex-1 bg-[#E2E6EC]" />
              </div>
            )}

            <div className="grid gap-2">
              <button
                type="button"
                onClick={onEnterAdminPreview}
                className="inline-flex min-h-[46px] w-full items-center justify-center rounded-xl border border-[#D5D9E0] bg-white px-4 py-2 text-[13.5px] font-semibold text-[#0A2A66] transition hover:bg-[#F5F7FA]"
              >
                Admin offline preview
              </button>
              <button
                type="button"
                onClick={onEnterAuthorPreview}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#E2E6EC] bg-white px-4 py-2 text-[13px] font-medium text-[#242A30] transition hover:bg-[#F5F7FA]"
              >
                Author Portal preview
              </button>
              <button
                type="button"
                onClick={onEnterBookstorePreview}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#E2E6EC] bg-white px-4 py-2 text-[13px] font-medium text-[#242A30] transition hover:bg-[#F5F7FA]"
              >
                Bookstore Manager preview
              </button>
            </div>
          </>
        )}
      </div>
    </AuthGateFrame>
  );
}

export function UnlinkedAccountGate({
  theme,
  motion,
  email,
  bootstrappedAdminEmail,
  authError,
  onSwitchAccount,
  onSignOut,
}: {
  theme: 'classic' | 'website';
  motion: 'enhanced' | 'reduced';
  email?: string | null;
  bootstrappedAdminEmail: string;
  authError?: string;
  onSwitchAccount: () => void;
  onSignOut: () => void;
}) {
  return (
    <AuthGateFrame
      theme={theme}
      motion={motion}
      kicker="Access verification"
      title="Access not yet linked"
      subtitle="This account is not yet authorized for an Astralink Admin or Author workspace."
    >
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-[#53647C]">
          Signed in as <strong className="text-[#242A30]">{email || 'unlinked account'}</strong>,
          which is neither an authorized administrator (
          <strong className="text-[#242A30]">{bootstrappedAdminEmail}</strong>) nor linked to an
          Author profile.
        </p>

        {authError && (
          <p
            role="alert"
            className="rounded-xl border border-[#F2C6C6] bg-[#FDF0F0] px-3.5 py-2.5 text-[13px] font-medium text-[#9E2222]"
          >
            {authError}
          </p>
        )}

        <div className="grid gap-2.5">
          <button
            type="button"
            onClick={onSwitchAccount}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0A2A66] px-4 py-2.5 text-[14px] font-semibold text-white transition hover:bg-[#173D78]"
          >
            <GoogleMark />
            <span>Switch account</span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-[#D5D9E0] bg-white px-4 py-2.5 text-[13px] font-semibold text-[#242A30] transition hover:bg-[#F5F7FA]"
          >
            <LogOut className="size-4" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </AuthGateFrame>
  );
}
