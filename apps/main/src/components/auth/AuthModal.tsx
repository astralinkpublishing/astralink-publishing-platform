import { requestEmailLink } from './emailLink';
import {appleEnabled, phoneEnabled, privatePreview, PhoneCode} from './LinkedSignIn';
import { AstralinkBusyIcon } from '../common/AstralinkLoader';
import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Smartphone } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { isPublicAuthEmail } from '../../lib/authIdentifiers';
import './authExperience.css';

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
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
    <svg className="h-5 w-5 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43Zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45Z" />
    </svg>
  );
}

type Step = 'welcome' | 'password' | 'register' | 'verify' | 'reset' | 'otp' | 'mobile';
const headings: Record<Step, string> = {
  welcome: 'Author sign in', password: 'Enter your password',
  register: 'Create your account', verify: 'Check your email',
  reset: 'Reset your password', otp: 'Mobile verification', mobile: 'Mobile sign in',
};

function firstStep(mode: AuthCardProps['initialMode'], method: AuthCardProps['initialMethod']): Step {
  if (method === 'mobile' && phoneEnabled && !privatePreview) return 'otp';
  if (mode === 'register' && !privatePreview) return 'register';
  return method === 'mobile' ? 'mobile' : 'welcome';
}

export const AuthCard: React.FC<AuthCardProps> = ({
  initialMode = 'login', initialMethod = 'email', reason, onSuccess, embedded, headingId, publishing,
}) => {
  const { signInWithEmail, signInWithMobile, signInWithApple, signInWithGoogle,
    sendPasswordReset, completePhoneLogin } = useAuth();
  const [step, setStep] = useState(() => firstStep(initialMode, initialMethod));
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [wait, setWait] = useState(0);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const pending = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  const previous = useRef(step);
  const id = useId();
  const Heading = embedded && !publishing ? 'h1' : 'h2';
  const address = email.trim().toLowerCase();
  const canText = phoneEnabled && !privatePreview;

  function go(next: Step) {
    setStep(next);
    setVisible(false);
    setPassword('');
    setNotice('');
    setError('');
  }
  useEffect(() => { go(firstStep(initialMode, initialMethod)); }, [initialMode, initialMethod]);
  useEffect(() => {
    if (step !== previous.current) title.current?.focus();
    previous.current = step;
  }, [step]);
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function run(task: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try { await task(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to continue. Please try again.'); }
    finally { pending.current = false; setBusy(false); }
  }
  async function submit() {
    if (step !== 'mobile' && !isPublicAuthEmail(address)) throw Error('Enter a valid email address.');
    if (step === 'welcome' && privatePreview) return go('password');
    if (step === 'welcome' || step === 'register' || step === 'verify') {
      if (wait > 0) throw Error('Please wait before requesting another sign-in link.');
      await requestEmailLink(address);
      setWait(60);
      go('verify');
      return;
    }
    if (step === 'reset') {
      await sendPasswordReset(address);
      return setNotice('If an account exists, a password reset link has been sent.');
    }
    if (step === 'mobile') await signInWithMobile(mobile, password);
    else await signInWithEmail(address, password);
    onSuccess?.();
  }
  const link = (label: string, next: Step) =>
    <button type="button" className="auth-link" disabled={busy} onClick={() => go(next)}>{label}</button>;
  const social = (provider: 'Google' | 'Apple') =>
    <button type="button" className="auth-provider" disabled={busy || privatePreview}
      onClick={() => void run(async () => {
        await (provider === 'Google' ? signInWithGoogle() : signInWithApple());
        onSuccess?.();
      })}>
      {provider === 'Google' ? <GoogleMark /> : <AppleMark />}Continue with {provider}
    </button>;

  return <div className="astral-auth-experience" data-auth-step={step}>
    <div className="auth-book" aria-hidden="true">
      <svg width="86" height="52" viewBox="0 0 86 52" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round" strokeLinecap="round">
        <circle cx="43" cy="17" r="10" fill="#ff7862" stroke="none"/>
        <path d="M43 42Q32 33 10 33L6 14Q29 13 43 25Q57 13 80 14L76 33Q54 33 43 42Z" fill="var(--paper)"/>
        <path d="M43 25V42M13 19Q29 19 38 26M14 24Q29 24 38 31M15 29Q29 29 38 36M48 26Q59 19 73 19M48 31Q59 24 72 24M48 36Q59 29 71 29" strokeWidth=".95"/>
        <path d="M4 20L8 37Q28 36 42 46H44Q58 36 78 37L82 20" strokeWidth="2"/>
      </svg>
    </div>
    <Heading tabIndex={-1} ref={title} id={headingId || id + '-title'}>
      {publishing && step === 'welcome' ? 'Sign in to continue' : headings[step]}
    </Heading>
    {step === 'welcome' && reason && <p>{reason}</p>}
    {step === 'register' && <p>Open the link we send to your email to create your account.</p>}
    {step === 'reset' && <p>Enter your email to receive a reset link.</p>}
    {step === 'verify' && <p>Open the sign-in link sent to <strong>{address}</strong>. On another device, enter the same email address.</p>}

    {step === 'otp' ? <PhoneCode onBusy={setBusy} done={() => { completePhoneLogin(); onSuccess?.(); }} /> :
      <form key={step} aria-busy={busy} onSubmit={e => { e.preventDefault(); void run(submit); }}>
        {['welcome','register','reset','password'].includes(step) && <label>
          <span className={step === 'welcome' ? 'sr-only' : ''}>Email address</span>
          <input required type="email" name="email" placeholder="Email address" autoComplete="email"
            maxLength={254} value={email} disabled={busy} onChange={e => setEmail(e.target.value)} />
        </label>}
        {step === 'mobile' && <label>Mobile number
          <input required type="tel" autoComplete="username" maxLength={20} value={mobile}
            disabled={busy} onChange={e => setMobile(e.target.value)} />
        </label>}
        {['password','mobile'].includes(step) && <>
          <div className="auth-password">
            <label htmlFor={id + '-password'}>Password</label>
            <input id={id + '-password'} required type={visible ? 'text' : 'password'} minLength={6} autoComplete="current-password" value={password}
              disabled={busy} onChange={e => setPassword(e.target.value)} />
            <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>
              {visible ? <EyeOff size={18}/> : <Eye size={18}/>}
            </button>
          </div>
        </>}
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <button className="auth-primary" type="submit" disabled={busy || (step === 'verify' && wait > 0)}>
          {busy && <AstralinkBusyIcon />}
          {step === 'welcome' ? (privatePreview ? 'Continue with email' : 'Email me a sign-in link') :
            step === 'register' ? 'Send sign-in link' :
            step === 'verify' ? (wait ? 'Resend in ' + wait + 's' : 'Resend link') :
            step === 'reset' ? 'Send reset link' : 'Sign in'}
        </button>
      </form>}
    {(step === 'welcome' || step === 'verify') && !privatePreview &&
      <div>{link('Use password instead', 'password')}</div>}
    {step === 'welcome' && <>
      {!privatePreview && <>
        <div className="auth-divider">or</div>
        {social('Google')}
        {appleEnabled && social('Apple')}
        {canText && <button className="auth-provider" type="button" disabled={busy} onClick={() => go('otp')}>
          <Smartphone size={19} aria-hidden="true"/>Continue with mobile OTP
        </button>}
      </>}
      {!canText && <div>{link('Sign in with mobile password', 'mobile')}</div>}
    </>}
    {step === 'password' && <div>{link('Forgot password?', 'reset')}</div>}
    {(step === 'welcome' || step === 'password') && !privatePreview &&
      <p className="auth-footer">New to Astralink? {link('Create account', 'register')}</p>}
    {step === 'otp' && <div>{link('Use mobile password instead', 'mobile')}</div>}
    {step !== 'welcome' && <button type="button" className="auth-link auth-back" disabled={busy}
      onClick={() => go(step === 'reset' ? 'password' : 'welcome')}>
      <ArrowLeft size={15} aria-hidden="true"/>{step === 'verify' ? 'Change email' : 'Back'}
    </button>}
    {!embedded && <p><a href="/terms">Terms &amp; Conditions</a> · <a href="/privacy">Privacy Policy</a></p>}
  </div>;
};

// Full-page sign-in for contextual requests; keep the initiating journey mounted in App.
export const AuthPage: React.FC = () => {
  const { authModalOpen, authModalOptions, closeAuthModal } = useAuth();
  const backRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!authModalOpen) return;
    window.scrollTo({ top: 0, behavior: 'auto' });
    backRef.current?.focus({ preventScroll: true });
  }, [authModalOpen]);

  if (!authModalOpen) return null;
  return (
    <div className="flex flex-1 flex-col pt-[65px] min-[900px]:pt-[73px]">
      <button ref={backRef} type="button" aria-label="Return to previous page" onClick={closeAuthModal} className="mx-auto mt-4 min-h-11 w-full max-w-[860px] px-5 text-left text-sm font-medium text-[#53647C] hover:underline">
        ← Back
      </button>
      <main className="astral-auth-main flex flex-1 items-center justify-center px-4 py-6 sm:px-5 sm:py-10 lg:items-start lg:pt-[clamp(12px,3vh,32px)] lg:pb-8">
        <div className="w-full max-w-[440px] lg:max-w-[860px]">
          <AuthCard
            embedded
            initialMode={authModalOptions.initialMode || 'login'}
            initialMethod={authModalOptions.initialMethod || 'email'}
            reason={authModalOptions.reason}
          />
        </div>
      </main>
    </div>
  );
};
