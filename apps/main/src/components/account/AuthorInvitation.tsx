import { useEffect, useRef, useState, type FormEvent } from 'react';
import { sendEmailVerification, type User } from 'firebase/auth';
import { linkAuthorInvitation } from '../../features/account/authorInvitation';
import { isSyntheticMobileEmail } from '../../lib/authIdentifiers';

export function AuthorInvitation({ user, origin, onLinked }: {
  user: User; origin: string; onLinked: () => void;
}) {
  const request = useRef<AbortController | null>(null);
  const retryKey = useRef('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [linked, setLinked] = useState(false);
  useEffect(() => () => request.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current || linked) return;
    const form = event.currentTarget;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setNotice('');
    try {
      if (!user.emailVerified) {
        await user.reload();
        if (controller.signal.aborted) return;
        if (!user.emailVerified) {
          await sendEmailVerification(user);
          setNotice('Check your inbox. After verification, return here and continue.');
        }
        return;
      }
      const fields = new FormData(form);
      retryKey.current ||= crypto.randomUUID();
      await linkAuthorInvitation(user, origin, String(fields.get('id') || ''), String(fields.get('code') || ''),
        retryKey.current, controller.signal);
      if (controller.signal.aborted) return;
      form.reset();
      setLinked(true);
      onLinked();
    } catch {
      if (!controller.signal.aborted) setNotice(user.emailVerified
        ? 'Unable to confirm the link. Check your email address and invitation details, then try again.'
        : 'Unable to verify your email. Please try again.');
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if (linked) return <p role="status">Account linked. Your books will appear here once publishing access is approved.</p>;
  const input = 'mt-1 block min-h-11 w-full rounded-xl border border-[#CBD5E1] px-3 text-base';
  return (
    <details className="text-[13px] text-[#4B5563]">
      <summary className="cursor-pointer py-2 font-medium text-[#0A2A66] hover:underline">Have an invitation code?</summary>
      {!user.email || isSyntheticMobileEmail(user.email) ? <p>Sign in with the email address on your invitation.</p> :
        <form onSubmit={submit} onChange={() => { retryKey.current = ''; }} className="mt-2 max-w-md space-y-3 rounded-xl border border-[#E5E7EB] bg-white p-4" autoComplete="off">
          <p className="break-words">Signed in as {user.email}</p>
          {user.emailVerified && <>
            <label className="block">Invitation ID<input className={input} name="id" required maxLength={64} disabled={busy} /></label>
            <label className="block">Invitation code<input className={input} name="code" type="password" autoComplete="one-time-code" required maxLength={128} disabled={busy} /></label>
          </>}
          <button type="submit" disabled={busy} className="min-h-11 rounded-xl bg-[#0A2A66] px-5 text-white disabled:opacity-60">
            {busy ? 'Checking…' : user.emailVerified ? 'Link my account' : 'Verify email to continue'}
          </button>
          {notice && <p role="status">{notice}</p>}
        </form>}
    </details>
  );
}
