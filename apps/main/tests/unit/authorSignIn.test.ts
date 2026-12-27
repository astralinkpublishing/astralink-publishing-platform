import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthCard, type AuthCardProps } from '../../src/components/auth/AuthModal';
import { indianPhone } from '../../src/components/auth/LinkedSignIn';

vi.mock('../../src/components/auth/emailLink', () => ({requestEmailLink: vi.fn()}));
vi.mock('../../src/context/AuthContext', () => ({useAuth: () => ({})}));
vi.mock('../../src/components/auth/LinkedSignIn', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/components/auth/LinkedSignIn')>(),
  phoneEnabled: true, appleEnabled: true, privatePreview: false,
}));

const render = (props: AuthCardProps = {}) => renderToStaticMarkup(createElement(AuthCard, props));
afterEach(() => vi.restoreAllMocks());

it('puts email before the three provider buttons without the liquid panel', () => {
  const view = render({ embedded: true });
  expect(view).toMatch(/Email me a sign-in link.*Continue with Google.*Continue with Apple.*Continue with mobile OTP/);
  expect(view).toContain('Create account');
  expect(view).not.toMatch(/astral-auth-wave|astral-auth-liquid|<iframe/);
});

it('starts passwordless signup with an email link', () => {
  const view = render({initialMode:'register'});
  expect(view).toContain('Email address');
  expect(view).toContain('Send sign-in link');
  expect(view).not.toContain('type="password"');
});

it('uses the OTP flow for new mobile users and keeps the old password login reachable', () => {
  const view = render({initialMethod:'mobile',initialMode:'register'});
  expect(view).toContain('Send code');
  expect(view).toContain('Use mobile password instead');
  expect(view).not.toContain('type="password"');
});

it('normalizes Indian mobile numbers and rejects incomplete numbers', () => {
  expect(indianPhone('98765 43210')).toBe('+919876543210');
  expect(indianPhone('+91 98765 43210')).toBe('+919876543210');
  expect(indianPhone('12345')).toBeNull();
});
