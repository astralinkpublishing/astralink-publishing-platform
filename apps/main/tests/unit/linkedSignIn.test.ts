import React from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { indianPhone } from '../../src/components/auth/LinkedSignIn';

vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({}) }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('Customer sign-in', () => {
  it('normalizes Indian numbers and rejects ambiguous input', () => {
    for (const value of ['9876543210', '+91 98765 43210', '09876543210']) {
      expect(indianPhone(value)).toBe('+919876543210');
    }
    for (const value of ['', '9876543210ext', '1234567890', '+1 9876543210']) {
      expect(indianPhone(value)).toBeNull();
    }
  });

  it('keeps Google and Apple enabled while holding mobile sign-in off the login screen', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_ASTRALINK_PHONE_OTP_ENABLED', 'false');
    vi.stubEnv('VITE_ASTRALINK_APPLE_SIGN_IN_ENABLED', 'true');
    const { AuthCard } = await import('../../src/components/auth/AuthModal');
    const html = render(React.createElement(AuthCard));
    expect(html).toContain('Continue with Google');
    expect(html).toContain('Continue with Apple');
    expect(html).toContain('Sign in');
    expect(html).not.toContain('Continue with mobile OTP');
    expect(html).not.toContain('Sign in with mobile');
  });

  it('locks the existing mobile alias during linking', async () => {
    const { PhoneCode } = await import('../../src/components/auth/LinkedSignIn');
    const html = render(
      React.createElement(PhoneCode, {
        done: vi.fn(),
        owner: { email: 'mobile.919876543210@phone.astralink.in' } as any,
      }),
    );
    expect(html).toContain('+919876543210');
    expect(html).toContain('readOnly');
  });
});

it('keeps network providers disabled in the private preview even with release flags', async () => {
  vi.resetModules();
  vi.stubEnv('MODE', 'canonical-staging');
  vi.stubEnv('VITE_ASTRALINK_PHONE_OTP_ENABLED', 'true');
  vi.stubEnv('VITE_ASTRALINK_APPLE_SIGN_IN_ENABLED', 'true');
  const { AuthCard } = await import('../../src/components/auth/AuthModal');
  const html = render(React.createElement(AuthCard));
  for (const method of ['Google', 'Apple']) {
    const button = html.split('</button>').find((s) => s.includes('Continue with ' + method));
    expect(button?.split('<button').at(-1)).toContain('disabled');
  }
});
