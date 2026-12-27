import { AstralinkBusyIcon } from '../../../main/src/components/common/AstralinkLoader';
import { useState } from 'react';
import { HelpCircle, LogOut, ShieldCheck } from 'lucide-react';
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
    <main
      className="auth-gate"
      data-theme={theme}
      data-motion={motion}
      aria-label={ariaLabel}
    >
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
          <div className="mx-auto mb-5 flex flex-col items-center justify-center gap-2">
            <img
              src={`${import.meta.env.BASE_URL}brand/astralink-signin-vertical.svg`}
              alt="Astralink Publishing"
              className="auth-signin-logo"
            />
            <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#53647C]">
              {kicker}
            </span>
          </div>

          <h1 className="auth-screen-title">{title}</h1>
          {subtitle && <p className="auth-screen-sub">{subtitle}</p>}

          <section className="auth-screen-card" aria-label={title}>
            {infoNotice && (
              <div
                role="status"
                className="mb-4 rounded-[12px] border border-[#E2E6EC] bg-[#F5F7FA] px-3.5 py-2.5 text-[12px] leading-relaxed text-[#53647C]"
              >
                {infoNotice === 'help'
                  ? 'Use the Google account approved for staff access.'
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
  onEnterAdminPreview,
  onEnterAuthorPreview,
  onEnterBookstorePreview,
}: StaffSignInGateProps) {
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
            ? 'This account has no staff access. Choose your approved Google account.'
            : 'Sign in with your authorized Google account.'
      }
    >
      <div className="space-y-3">
        {errorMessage && (
          <p
            role="alert"
            className="rounded-[12px] border border-[#F2C6C6] bg-[#FDF0F0] px-3.5 py-2.5 text-[13px] font-medium text-[#9E2222]"
          >
            {errorMessage}
          </p>
        )}

        {!isolatedPreview && (
          <button
            type="button"
            disabled={signingIn}
            onClick={onSignInWithGoogle}
            className="inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-[14px] border border-[#D5D9E0] bg-white px-4 py-3 text-[14px] font-semibold text-[#1D1D1F] transition-colors hover:bg-[#F7F8FA] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {signingIn ? <AstralinkBusyIcon /> : <GoogleMark />}
            <span>{switchAccount ? 'Switch Google account' : 'Sign in with Google'}</span>
          </button>
        )}

        {switchAccount && (
          <a href="/account" className="flex min-h-[44px] items-center justify-center rounded-lg text-sm font-semibold text-[#0A2A66] hover:underline">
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
                className="inline-flex min-h-[48px] w-full items-center justify-center rounded-[14px] border border-[#D5D9E0] bg-white px-4 py-2.5 text-[14px] font-semibold text-[#0A2A66] transition-colors hover:bg-[#F5F7FA]"
              >
                Admin offline preview
              </button>
              <button
                type="button"
                onClick={onEnterAuthorPreview}
                className="inline-flex min-h-[46px] w-full items-center justify-center rounded-[14px] border border-[#E2E6EC] bg-white px-4 py-2.5 text-[13px] font-medium text-[#242A30] transition-colors hover:bg-[#F5F7FA]"
              >
                Author Portal preview
              </button>
              <button
                type="button"
                onClick={onEnterBookstorePreview}
                className="inline-flex min-h-[46px] w-full items-center justify-center rounded-[14px] border border-[#E2E6EC] bg-white px-4 py-2.5 text-[13px] font-medium text-[#242A30] transition-colors hover:bg-[#F5F7FA]"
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
      subtitle="Your Google account is not yet authorized for an Astralink Admin or Author workspace."
    >
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-[#53647C]">
          You are signed in as <strong className="text-[#242A30]">{email}</strong>, which is
          neither an authorized administrator (
          <strong className="text-[#242A30]">{bootstrappedAdminEmail}</strong>) nor linked to an
          Author profile. Ask an Astralink coordinator to send an author invitation or grant staff
          access.
        </p>

        {authError && (
          <p
            role="alert"
            className="rounded-[12px] border border-[#F2C6C6] bg-[#FDF0F0] px-3.5 py-2.5 text-[13px] font-medium text-[#9E2222]"
          >
            {authError}
          </p>
        )}

        <div className="grid gap-2.5">
          <button
            type="button"
            onClick={onSwitchAccount}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[14px] bg-[#0A2A66] px-4 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#173D78]"
          >
            <GoogleMark />
            <span>Switch Google account</span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[14px] border border-[#D5D9E0] bg-white px-4 py-2.5 text-[13px] font-semibold text-[#242A30] transition-colors hover:bg-[#F5F7FA]"
          >
            <LogOut className="size-4" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </AuthGateFrame>
  );
}
