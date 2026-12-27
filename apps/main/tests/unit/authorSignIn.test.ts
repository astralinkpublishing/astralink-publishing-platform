import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthCard, AUTH_HEADING, type AuthCardProps } from '../../src/components/auth/AuthModal';
import { indianPhone } from '../../src/components/auth/LinkedSignIn';

vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({}) }));
vi.mock('../../src/components/auth/LinkedSignIn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/components/auth/LinkedSignIn')>()),
  phoneEnabled: false,
  appleEnabled: true,
  privatePreview: false,
}));

const render = (props: AuthCardProps = {}) => renderToStaticMarkup(createElement(AuthCard, props));
afterEach(() => vi.restoreAllMocks());

it('renders the redesigned sign-in card with Google, Apple, and email password without magic link or mobile', () => {
  const view = render({ embedded: true });
  expect(view).toContain(AUTH_HEADING);
  expect(view).toMatch(/Continue with Google.*Continue with Apple/);
  expect(view).toContain('role="tablist"');
  expect(view).toContain('Sign in');
  expect(view).toContain('Create account');
  expect(view).toContain('type="password"');
  expect(view).not.toContain('Email me a sign-in link');
  expect(view).not.toContain('Continue with mobile OTP');
  expect(view).not.toContain('Sign in with mobile');
  expect(view).not.toMatch(/astral-auth-wave|astral-auth-liquid|<iframe/);
});

it('starts signup with a compact full name, email, and password form that sends an email OTP', () => {
  const view = render({ initialMode: 'register' });
  expect(view).toContain('Full name');
  expect(view).toContain('Email address');
  expect(view).toContain('Password');
  expect(view).toContain('Send verification code');
  expect(view).not.toContain('Send sign-in link');
});

it('keeps indianPhone helper working while mobile login is on hold', () => {
  expect(indianPhone('98765 43210')).toBe('+919876543210');
  expect(indianPhone('+91 98765 43210')).toBe('+919876543210');
  expect(indianPhone('12345')).toBeNull();
});
