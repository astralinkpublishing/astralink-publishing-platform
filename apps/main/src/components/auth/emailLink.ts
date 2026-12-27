import { isSignInWithEmailLink, sendSignInLinkToEmail, signInWithEmailLink } from 'firebase/auth';
import { auth } from '../../lib/firebase';
import { isPublicAuthEmail } from '../../lib/authIdentifiers';
import { planStartHref, publishingSignInReturn, publishingSignInHref } from '../../lib/unifiedAccountRoutes';

const key = 'astralink.pendingEmailSignIn';
const enabled = import.meta.env.MODE !== 'canonical-staging';

// Only include a validated plan or a portal marker. Never include the email,
// invitation codes, arbitrary query parameters or a supplied redirect URL.
export function callbackUrl(source: URL, request: string) {
  const url = new URL('/account', source.origin);
  url.searchParams.set('request', request);
  const plan = source.searchParams.get('plan');
  if (source.pathname === '/publish' && plan && planStartHref(plan) !== '/plans') {
    url.searchParams.set('plan', plan);
  } else if (publishingSignInReturn(source)) {
    url.searchParams.set('portal', '1');
  }
  return url.href;
}

export async function requestEmailLink(email: string) {
  if (!enabled || !isPublicAuthEmail(email)) throw Error('Enter a valid email address.');
  const request = crypto.randomUUID();
  try {
    await sendSignInLinkToEmail(auth, email, {
      url: callbackUrl(new URL(window.location.href), request), handleCodeInApp: true,
    });
  } catch (err) {
    if ((err as {code?: string}).code === 'auth/too-many-requests') {
      throw Error('Please wait before requesting another link.');
    }
    throw Error('Could not send your link. Try again or use another sign-in method.');
  }
  try {
    localStorage.setItem(key, JSON.stringify({request, email, expires: Date.now() + 3600000}));
  } catch { /* The callback can always ask the author for their address. */ }
}

export function readEmailLink() {
  const link = window.location.href;
  const url = new URL(link);
  if (!enabled || url.pathname !== '/account' || url.searchParams.get('mode') !== 'signIn') return null;
  window.history.replaceState(null, '', '/account');
  const request = url.searchParams.get('request');
  const plan = url.searchParams.get('plan');
  const destination = plan && planStartHref(plan) !== '/plans' ? planStartHref(plan)
    : url.searchParams.get('portal') === '1' ? publishingSignInHref('/account/publishing/', url.origin) : '/account';
  let remembered = '';
  try {
    const hint = JSON.parse(localStorage.getItem(key) || 'null');
    if (hint && hint.expires <= Date.now()) localStorage.removeItem(key);
    if (request && hint?.request === request && hint.expires > Date.now() &&
        typeof hint.email === 'string' && isPublicAuthEmail(hint.email)) remembered = hint.email;
  } catch { /* Cross-device flow. */ }
  return {
    remembered, destination,
    async complete(input: string) {
      const email = input.trim().toLowerCase();
      if (!isPublicAuthEmail(email)) throw Error('Enter the address that received the link.');
      await auth.authStateReady();
      if (auth.currentUser) throw Error('You are already signed in. Open your account or sign out first.');
      try {
        if (!isSignInWithEmailLink(auth, link)) throw Error();
        await signInWithEmailLink(auth, email, link);
      } catch (err) {
        if ((err as {code?: string}).code === 'auth/network-request-failed') {
          throw Error('Check your connection and try again.');
        }
        throw Error('Check your email address. If this link expired or was already used, request another.');
      }
      try {
        if (JSON.parse(localStorage.getItem(key) || 'null')?.request === request) localStorage.removeItem(key);
      } catch { /* Storage may be unavailable. */ }
    },
  };
}
