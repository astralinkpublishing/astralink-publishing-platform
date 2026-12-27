import { useEffect, useRef, useState } from 'react';
import type { readEmailLink } from './emailLink';
import './authExperience.css';

export default function EmailLinkReturn({ action }: {action: NonNullable<ReturnType<typeof readEmailLink>>}) {
  const [email, setEmail] = useState(action.remembered);
  const [busy, setBusy] = useState(Boolean(action.remembered));
  const [error, setError] = useState('');
  const pending = useRef(false);
  async function finish(address: string) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await action.complete(address);
      window.location.replace(action.destination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please request a new sign-in link.');
      setBusy(false);
      pending.current = false;
    }
  }
  useEffect(() => {
    if (action.remembered) void finish(action.remembered);
  }, [action]);
  return <main className="astral-auth-main flex min-h-screen items-center px-5">
    <div className="astral-auth-experience">
      <h1>{busy ? 'Signing you in…' : 'Confirm your email'}</h1>
      {!busy && <>
        <p>Enter the address where you received your Astralink sign-in link.</p>
        <form onSubmit={event => {event.preventDefault(); void finish(email);}}>
          <label>Email address
            <input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/>
          </label>
          {error && <p role="alert">{error}</p>}
          <button type="submit">Sign in</button>
        </form>
        <a className="auth-link inline-flex items-center min-h-11" href="/account">Back to account</a>
      </>}
    </div>
  </main>;
}
