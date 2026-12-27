import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { callbackUrl, readEmailLink, requestEmailLink } from '../../src/components/auth/emailLink';
import { sendSignInLinkToEmail, signInWithEmailLink } from 'firebase/auth';
import { auth } from '../../src/lib/firebase';

vi.mock('../../src/lib/firebase', () => ({auth: {authStateReady: async () => {}, currentUser: null}}));
vi.mock('firebase/auth', () => ({
  isSignInWithEmailLink: () => true, sendSignInLinkToEmail: vi.fn(), signInWithEmailLink: vi.fn(),
}));

const origin = 'https://author.example.invalid';
const email = 'author@example.invalid';
const location = {href: origin + '/account'};
const history = {replaceState: vi.fn()};
const store = new Map<string,string>();
beforeEach(() => {
  location.href = origin + '/account';
  vi.stubGlobal('window',{location,history});
  vi.stubGlobal('localStorage',{setItem: store.set.bind(store), getItem:store.get.bind(store), removeItem:store.delete.bind(store)});
});
afterEach(() => {store.clear(); vi.unstubAllGlobals(); vi.clearAllMocks();});

it('keeps the address out of the callback and clears the hint after login', async () => {
  await requestEmailLink(email);
  const settings = vi.mocked(sendSignInLinkToEmail).mock.calls[0][2];
  expect(settings.handleCodeInApp).toBe(true);
  expect(settings.url).not.toContain('author%40');
  location.href = settings.url + '&mode=signIn&oobCode=fixture';
  const action = readEmailLink()!;
  expect(action.remembered).toBe(email);
  expect(history.replaceState).toHaveBeenCalledWith(null,'','/account');
  await action.complete(action.remembered);
  expect(signInWithEmailLink).toHaveBeenCalledWith(auth,email,location.href);
  expect(store.size).toBe(0);
});
it('ignores an email supplied by the URL or a different request',async () => {
  await requestEmailLink(email);
  location.href = origin + '/account?mode=signIn&request=other&email=someone@example.invalid&next=https://example.invalid';
  const action=readEmailLink()!;
  expect(action.remembered).toBe('');
  expect(action.destination).toBe('/account');
  await action.complete(email);
  expect(signInWithEmailLink).toHaveBeenCalledWith(auth,email,location.href);
});
it('does not change a current session',async () => {
  location.href = origin + '/account?mode=signIn';
  Object.assign(auth,{currentUser:{uid:'existing'}});
  try {
    await expect(readEmailLink()!.complete(email)).rejects.toThrow('already signed in');
    expect(signInWithEmailLink).not.toHaveBeenCalled();
  } finally {Object.assign(auth,{currentUser:null});}
});
it('keeps safe plan and portal destinations and drops other parameters',()=>{
  const url = new URL(callbackUrl(new URL(origin+'/publish?plan=galaxy&token=private'),'id'));
  expect(url.search).toBe('?request=id&plan=galaxy');
  location.href=url.href+'&mode=signIn';
  expect(readEmailLink()!.destination).toBe('/publish?plan=galaxy&mode=buy');
  expect(callbackUrl(new URL(origin+'/account?next=/account/publishing/'),'id')).toContain('portal=1');
});
it('leaves unrelated verification actions alone and rejects mobile aliases',async ()=>{
  location.href=origin+'/account?mode=verifyEmail';
  expect(readEmailLink()).toBeNull();
  await expect(requestEmailLink('mobile.123@phone.astralink.in')).rejects.toThrow();
  expect(sendSignInLinkToEmail).not.toHaveBeenCalled();
});

it('keeps the publishing marker without leaking the return fragment into the email',()=>{
  const link=callbackUrl(new URL(origin+'/account#publishing-return=%2Faccount%2Fpublishing%2F%3Fproject%3Dprivate'),'id');
  expect(link).toContain('portal=1');
  expect(link).not.toContain('private');
  location.href=link+'&mode=signIn';
  expect(readEmailLink()?.destination).toBe('/account#publishing-return=%2Faccount%2Fpublishing%2F');
});
