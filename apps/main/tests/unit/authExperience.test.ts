import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { isPublicAuthEmail, isUnknownResetAccount, mobileToAuthEmail } from '../../src/lib/authIdentifiers';
import { AuthCard, AuthPage, AUTH_HEADING, AUTH_LOGIN_ARTWORK_SRC } from '../../src/components/auth/AuthModal';

vi.mock('../../src/components/auth/LinkedSignIn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/components/auth/LinkedSignIn')>()),
  phoneEnabled: false,
  appleEnabled: true,
  privatePreview: false,
}));

vi.mock('../../src/context/AuthContext', () => ({
  useAuth: () => ({
    authModalOpen: true,
    authModalOptions: {},
    closeAuthModal: vi.fn(),
    signInWithEmail: vi.fn(),
    requestEmailSignupOtp: vi.fn(),
    verifyEmailSignupOtp: vi.fn(),
    signInWithMobile: vi.fn(),
    signInWithGoogle: vi.fn(),
    signInWithApple: vi.fn(),
    sendPasswordReset: vi.fn(),
  }),
}));

describe('Astralink sign-in experience', () => {
  it('renders the editorial heading, segmented tabs, Google/Apple buttons, and password sign-in', () => {
    const html = renderToStaticMarkup(React.createElement(AuthCard, { embedded: true }));
    expect(html).toContain(AUTH_HEADING);
    expect(html).toContain('astral-auth-experience');
    expect(html).toContain('data-auth-step="signin"');
    expect(html).toContain('data-auth-registering="false"');
    expect(html).toContain('Continue with Google');
    expect(html).toContain('Continue with Apple');
    expect(html).toContain('Forgot password?');
    expect(html).toContain('Create account');
    expect(html).not.toContain('Email me a sign-in link');
    expect(html).not.toContain('Sign in with mobile');
    expect(html).not.toContain('Continue with mobile OTP');
    expect(html).not.toContain('astralink-signin-logo.html');
  });

  it('renders AuthPage in the Claude-inspired split-screen shell with the framed library artwork', () => {
    const html = renderToStaticMarkup(React.createElement(AuthPage));
    expect(html).toContain('astral-auth-split');
    expect(html).toContain('astral-auth-art-frame');
    expect(html).toContain(AUTH_LOGIN_ARTWORK_SRC);
    expect(html).toContain('astralink-horizontal.svg');
    expect(html).toContain('<main');
    expect(html).toContain('Return to previous page');
    expect(html).toContain('Terms &amp; Conditions');
    expect(html).toContain('Privacy Policy');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('aria-modal');
    expect(html).toContain('Continue with Google');
  });

  it('preserves the existing mobile alias while reserving it from email registration and reset', () => {
    expect(mobileToAuthEmail('9876543210')).toBe('mobile.919876543210@phone.astralink.in');
    expect(isPublicAuthEmail(' mobile.919876543210@PHONE.ASTRALINK.IN ')).toBe(false);
    expect(isPublicAuthEmail('reader@example.com')).toBe(true);
    expect(isPublicAuthEmail('invalid')).toBe(false);
  });

  it('only treats unknown accounts as a generic successful reset response', () => {
    expect(isUnknownResetAccount({ code: 'auth/user-not-found' })).toBe(true);
    expect(isUnknownResetAccount({ code: 'auth/network-request-failed' })).toBe(false);
    expect(isUnknownResetAccount({ code: 'auth/too-many-requests' })).toBe(false);
    expect(isUnknownResetAccount(null)).toBe(false);
  });

  it('uses a compact single-password email signup form requiring OTP verification', () => {
    const html = renderToStaticMarkup(
      React.createElement(AuthCard, { embedded: true, initialMode: 'register' }),
    );
    expect(html).toContain('data-auth-step="signup"');
    expect(html).toContain('data-auth-registering="true"');
    expect(html).toContain('name="fullName"');
    expect(html).toContain('name="email"');
    expect(html).toContain('name="password"');
    expect(html).not.toContain('Confirm password');
    expect(html).not.toContain('name="confirmPassword"');
    expect(html).toContain('minLength="6"');
    expect(html).toContain('aria-label="Show password"');
    expect(html).toContain('Send verification code');
  });
});
