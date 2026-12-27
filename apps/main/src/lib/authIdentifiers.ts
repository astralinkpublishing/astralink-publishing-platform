const SYNTHETIC_MOBILE_DOMAIN = '@phone.astralink.in';
const SYNTHETIC_MOBILE_PREFIX = 'mobile.';

export function normalizeMobileDigits(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let digits = trimmed.replace(/\D/g, '');
  if (digits.startsWith('00') && digits.length > 10) {
    digits = digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits.slice(1))) {
    digits = `91${digits.slice(1)}`;
  } else if (digits.length === 10 && /^[6-9]/.test(digits)) {
    digits = `91${digits}`;
  }

  if (digits.length < 7 || digits.length > 15) {
    return null;
  }

  return digits;
}

export function mobileToAuthEmail(rawMobile: string): string | null {
  const digits = normalizeMobileDigits(rawMobile);
  if (!digits) return null;
  return `${SYNTHETIC_MOBILE_PREFIX}${digits}${SYNTHETIC_MOBILE_DOMAIN}`;
}

export function isSyntheticMobileEmail(email?: string | null): boolean {
  if (!email) return false;
  const lower = email.trim().toLowerCase();
  return lower.startsWith(SYNTHETIC_MOBILE_PREFIX) && lower.endsWith(SYNTHETIC_MOBILE_DOMAIN);
}

export function extractMobileDigitsFromAuthEmail(email?: string | null): string | null {
  if (!isSyntheticMobileEmail(email) || !email) return null;
  const lower = email.trim().toLowerCase();
  const digits = lower.slice(
    SYNTHETIC_MOBILE_PREFIX.length,
    lower.length - SYNTHETIC_MOBILE_DOMAIN.length,
  );
  return /^\d{7,15}$/.test(digits) ? digits : null;
}

export function formatDisplayPhone(rawOrDigits?: string | null): string {
  if (!rawOrDigits) return '';
  const digits = rawOrDigits.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return rawOrDigits.trim();
}

export function isValidEmailAddress(email: string): boolean {
  const cleaned = email.trim();
  return cleaned.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned);
}

// Synthetic mobile identifiers are reserved for the existing mobile/password flow.
export function isPublicAuthEmail(email: string): boolean {
  return isValidEmailAddress(email) && !email.trim().toLowerCase().endsWith(SYNTHETIC_MOBILE_DOMAIN);
}

// Reset responses should not disclose whether an email is registered.
export function isUnknownResetAccount(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'auth/user-not-found';
}

export function mapFirebaseAuthError(error: unknown, method: 'email' | 'mobile' | 'google'): string {
  const code = (error as { code?: string })?.code || '';

  switch (code) {
    case 'auth/email-already-in-use':
      return method === 'mobile'
        ? 'An account with this mobile number already exists. Please sign in instead.'
        : 'An account with this email already exists. Please sign in instead.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return method === 'mobile'
        ? 'Incorrect mobile number or password.'
        : 'Incorrect email or password.';
    case 'auth/weak-password':
      return 'Please choose a stronger password with at least 6 characters.';
    case 'auth/invalid-email':
      return method === 'mobile'
        ? 'Please enter a valid 10-digit mobile number.'
        : 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many login attempts. Please wait a few minutes and try again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in was cancelled.';
    case 'auth/popup-blocked':
      return 'Allow pop-ups to continue with Google, or use email.';
    case 'auth/account-exists-with-different-credential':
      return 'Use your original sign-in method to access this account.';
    case 'auth/operation-not-allowed':
      return 'This sign-in option is unavailable. Try another method.';
    case 'auth/network-request-failed':
      return 'Check your internet connection and try again.';
    default:
      return 'Authentication failed. Please try again.';
  }
}
