import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { isPublicAuthEmail, isUnknownResetAccount, mobileToAuthEmail } from '../../src/lib/authIdentifiers';
import { AuthCard, AuthPage } from '../../src/components/auth/AuthModal';

vi.mock('../../src/context/AuthContext', () => ({
  useAuth: () => ({
    authModalOpen: true, authModalOptions: {},
    closeAuthModal: vi.fn(), signInWithEmail: vi.fn(), signUpWithEmail: vi.fn(),
    signInWithMobile: vi.fn(), signUpWithMobile: vi.fn(), signInWithGoogle: vi.fn(), sendPasswordReset: vi.fn(),
  }),
}));

describe('Astralink sign-in experience', () => {
  it('keeps the approved heading, subtitle, original animated logo and discoverable registration', () => {
    const html = renderToStaticMarkup(React.createElement(AuthCard, { embedded: true }));
    expect(html).toContain('Ready for your next chapter?');
    expect(html).not.toContain('A space for stories, ideas and possibilities.');
    expect(html).toContain('astralink-signin-logo.html');
    expect(html).not.toContain('data-auth-home');
    expect(html).toContain('Continue with Google');
    expect(html).toContain('Continue with email');
    expect(html).toContain('Sign in with mobile');
    expect(html).not.toContain('More sign-in options');
    expect(html).toContain('New to Astralink?');
    expect(html).toContain('Create account');
    expect(html).toContain('data-auth-controls');
    expect(html).toContain('lg:max-w-[860px]');
    expect(html).toContain('astral-auth-wave');
    expect(html).toContain('data-auth-registering="false"');
    expect(html).toContain('astral-auth-experience');
    expect(html).toContain('data-auth-step="welcome"');
    expect(html).toContain('astral-auth-liquid');
    expect(html).toContain('astral-auth-surface mx-auto w-full max-w-[440px]');
    expect(html).toContain('Enter your email');
    expect(html.match(/rounded-\[14px\]/g)?.length).toBeGreaterThanOrEqual(3);
  });
  it('renders contextual sign-in inside the shared website navigation', () => {
    const html = renderToStaticMarkup(React.createElement(AuthPage));
    expect(html).not.toContain('<header');
    expect(html).toContain('<main');
    expect(html).not.toContain('<footer');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('aria-modal');
    expect(html).toContain('Return to previous page');
    expect(html).not.toContain('data-auth-home');
    expect(html).toContain('astralink-signin-logo.html');
    expect(html).not.toContain('02_Horizontal_a6c5acb3.svg');
    expect(html).not.toContain('Back to website');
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
  it('streamlines email and mobile registration to a single password field with show/hide toggle', () => {
    for (const initialMethod of ['email', 'mobile'] as const) {
      const html = renderToStaticMarkup(
        React.createElement(AuthCard, { embedded: true, initialMode: 'register', initialMethod }),
      );
      expect(html).toContain('astral-auth-liquid');
      expect(html).toContain(initialMethod === 'email' ? 'data-auth-step="register"' : 'data-auth-step="mobile-register"');
      expect(html).toContain('data-auth-registering="true"');
      expect(html).not.toContain('Confirm password');
      expect(html).not.toContain('name="confirmPassword"');
      expect(html).toContain('name="password"');
      expect(html).toContain('minLength="6"');
      expect(html).toContain('Must be at least 6 characters.');
      expect(html).toContain('aria-label="Show password"');
      expect(html).toContain('h-11 w-11');
    }
  });
});
