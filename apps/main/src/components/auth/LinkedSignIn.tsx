import React, { useEffect, useRef, useState } from 'react';
import type { ConfirmationResult, RecaptchaVerifier, User } from 'firebase/auth';
import { extractMobileDigitsFromAuthEmail } from '../../lib/authIdentifiers';

export const privatePreview = import.meta.env.MODE === 'canonical-staging';
export const phoneEnabled = import.meta.env.MODE === 'browser-test' || import.meta.env.VITE_ASTRALINK_PHONE_OTP_ENABLED === 'true';
export const appleEnabled = import.meta.env.MODE === 'browser-test' || import.meta.env.VITE_ASTRALINK_APPLE_SIGN_IN_ENABLED === 'true';
const action = 'min-h-11 rounded-xl bg-[#0A2A66] px-4 text-sm font-semibold text-white disabled:opacity-60';
const link = 'min-h-11 text-sm font-semibold text-[#0A2A66] underline disabled:opacity-60';

export function indianPhone(raw: string) {
  const digits = raw.replace(/[ ()-]/g, '');
  const match = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(digits);
  return match ? '+91' + match[1] : null;
}

function explanation(e: unknown) {
  switch ((e as {code?: string})?.code) {
    case 'auth/invalid-verification-code': return 'Check the six digits and try again.';
    case 'auth/code-expired': return 'Your code expired. Request another code.';
    case 'auth/too-many-requests': return 'Too many attempts. Please wait before trying again.';
    case 'auth/credential-already-in-use':
    case 'auth/account-exists-with-different-credential': return 'Already linked to another account. Use your original sign-in method or contact support.';
    case 'auth/requires-recent-login': return 'Sign in again before adding a login method.';
    default: return 'Verification failed. Retry or use your original sign-in method.';
  }
}

export function PhoneCode({ owner, done, onBusy }: {owner?: User; done: () => void; onBusy?: (busy: boolean) => void}) {
  const alias = owner && extractMobileDigitsFromAuthEmail(owner.email);
  const [number, setNumber] = useState(alias ? '+' + alias : '');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState<ConfirmationResult>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const captcha = useRef<HTMLDivElement>(null);
  const verifier = useRef<RecaptchaVerifier | null>(null);
  const pending = useRef(false);
  useEffect(() => () => { verifier.current?.clear(); verifier.current = null; }, []);
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setWait(wait-1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);
  async function submit(resend = false) {
    if (pending.current || privatePreview || !phoneEnabled || ((!sent || resend) && wait)) return;
    const phone = indianPhone(number);
    if (!phone) return setError('Enter a valid 10-digit Indian mobile number.');
    pending.current = true;
    onBusy?.(true);
    setBusy(true);
    setError('');
    try {
      const [{auth}, sdk] = await Promise.all([import('../../lib/firebase'), import('firebase/auth')]);
      if (!captcha.current) return;
      if ((owner && auth.currentUser?.uid !== owner.uid) || (!owner && auth.currentUser)) {
        return setError('Your session changed. Refresh and try again.');
      }
      if (sent && !resend) {
        const result = await sent.confirm(code);
        if (owner && result.user.uid !== owner.uid) throw Error();
        done();
        return;
      }
      const box = new sdk.RecaptchaVerifier(auth, captcha.current, {size: 'invisible'});
      verifier.current = box;
      setCode('');
      const next = owner ? await sdk.linkWithPhoneNumber(owner, phone, box)
                         : await sdk.signInWithPhoneNumber(auth, phone, box);
      setSent(next);
      setWait(60);
    } catch (e) { setError(explanation(e)); }
    finally {
      verifier.current?.clear();
      verifier.current = null;
      pending.current = false;
      onBusy?.(false);
      setBusy(false);
    }
  }
  return <form className="grid gap-3 text-sm" aria-busy={busy} onSubmit={e => { e.preventDefault(); void submit(); }}>
    {!sent ? <>
      <label>Mobile number (+91)
        <input className="mt-1 w-full rounded-xl border p-3" type="tel" required maxLength={18}
          placeholder="10-digit mobile number" autoComplete="tel" value={number} readOnly={!!alias} disabled={busy} onChange={e=>setNumber(e.target.value)} />
      </label>
      {!owner && <label className="text-xs leading-5"><input type="checkbox" required /> I’ve linked this number or want to create a new account.</label>}
      {!owner && <p className="text-xs">Already have books here? Sign in as usual and link your number in Account &amp; security first.</p>}
      <p className="text-xs">Google receives your number for verification and abuse prevention. SMS charges may apply.</p>
    </> : <>
      <label>Code sent to •••• {number.slice(-4)}
        <input className="mt-1 w-full rounded-xl border p-3" required autoFocus inputMode="numeric" autoComplete="one-time-code"
          pattern="[0-9]{6}" maxLength={6} disabled={busy} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,''))} />
      </label>
      {!alias && <button className={link} type="button" disabled={busy} onClick={() => {
        setSent(undefined); setError(''); setCode('');
      }}>Change number</button>}
      <button className={link} type="button" disabled={busy || !!wait} onClick={()=>void submit(true)}>{wait ? 'Resend in '+wait+'s' : 'Resend code'}</button>
    </>}
    <div ref={captcha} />
    {error && <p role="alert" className="text-red-800">{error}</p>}
    <button type="submit" className={action} disabled={busy || (!sent && wait > 0)}>{busy ? 'Please wait…' : sent ? 'Verify code' : wait ? 'Send in ' + wait + 's' : 'Send code'}</button>
  </form>;
}

export function LinkSignIn({user}: {user: User}) {
  const [phone, setPhone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (privatePreview) return null;
  async function addApple() {
    setBusy(true);
    setMessage('');
    try {
      const {OAuthProvider, linkWithPopup} = await import('firebase/auth');
      const provider = new OAuthProvider('apple.com');
      provider.addScope('email');
      const result = await linkWithPopup(user, provider);
      if (result.user.uid !== user.uid) throw Error();
      setMessage('Apple ID linked.');
    } catch(e) { setMessage(explanation(e)); }
    finally { setBusy(false); }
  }
  return <>
    {phoneEnabled && !user.phoneNumber && (phone ?
      <PhoneCode owner={user} done={()=>{setPhone(false); setMessage('Mobile OTP linked.');}} /> :
      <button className={link} type="button" disabled={busy} onClick={()=>setPhone(true)}>Link mobile OTP</button>)}
    {appleEnabled && !phone && !user.providerData.some(p=>p.providerId==='apple.com') &&
      <button className={link+' block'} type="button" disabled={busy} onClick={()=>void addApple()}>Link Apple ID</button>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </>;
}
