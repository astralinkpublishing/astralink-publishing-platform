import { describe, expect, it } from 'vitest';
import {
  extractMobileDigitsFromAuthEmail,
  formatDisplayPhone,
  isSyntheticMobileEmail,
  mobileToAuthEmail,
  mapFirebaseAuthError,
  normalizeMobileDigits,
} from '../../src/lib/authIdentifiers';
import {
  calculateBookOrderBreakdown,
  EBOOK_GST_RATE,
  EBOOK_SAC,
  PRINTED_BOOK_GST_RATE,
  PRINTED_BOOK_HSN,
} from '../../src/lib/bookstoreCatalog';
import {
  evaluateZohoBooksConfig,
  loadZohoBooksConfig,
  normalizeZohoBooksDomain,
} from '../../server/zoho-books/config';
import { isValidZohoBooksInvoiceId } from '../../server/zoho-books/client';

describe('Firebase Mobile + Password auth identifier helpers', () => {
  it('normalizes 10-digit Indian mobile numbers with country code 91', () => {
    expect(normalizeMobileDigits('9876543210')).toBe('919876543210');
    expect(normalizeMobileDigits('+91 98765-43210')).toBe('919876543210');
    expect(normalizeMobileDigits('09876543210')).toBe('919876543210');
    expect(normalizeMobileDigits('123')).toBeNull();
  });

  it('builds and parses deterministic synthetic emails for mobile login', () => {
    const authEmail = mobileToAuthEmail('98765 43210');
    expect(authEmail).toBe('mobile.919876543210@phone.astralink.in');
    expect(isSyntheticMobileEmail(authEmail)).toBe(true);
    expect(isSyntheticMobileEmail('author@astralink.in')).toBe(false);
    expect(extractMobileDigitsFromAuthEmail(authEmail)).toBe('919876543210');
    expect(formatDisplayPhone('919876543210')).toBe('+91 98765 43210');
  });
});

describe('Bookstore catalog GST calculation', () => {
  it('applies 0% GST (HSN 4901) for printed paperback books', () => {
    const breakdown = calculateBookOrderBreakdown('book-alchemy-of-words', 'paperback', 2);
    expect(breakdown).not.toBeNull();
    expect(breakdown?.gstRatePercent).toBe(PRINTED_BOOK_GST_RATE);
    expect(breakdown?.gstAmount).toBe(0);
    expect(breakdown?.baseAmount).toBe(798);
    expect(breakdown?.totalAmount).toBe(798);
    expect(breakdown?.hsnOrSac).toBe(PRINTED_BOOK_HSN);
  });

  it('applies 18% GST (SAC 998912) for digital eBooks', () => {
    const breakdown = calculateBookOrderBreakdown('book-alchemy-of-words', 'ebook', 1);
    expect(breakdown).not.toBeNull();
    expect(breakdown?.gstRatePercent).toBe(EBOOK_GST_RATE);
    expect(breakdown?.baseAmount).toBe(199);
    expect(breakdown?.gstAmount).toBe(35.82);
    expect(breakdown?.totalAmount).toBe(234.82);
    expect(breakdown?.hsnOrSac).toBe(EBOOK_SAC);
  });
});

describe('Zoho Books configuration and validation', () => {
  it('resolves regional Zoho Books API and Accounts endpoints safely', () => {
    expect(normalizeZohoBooksDomain('IN')).toBe('IN');
    expect(normalizeZohoBooksDomain('COM')).toBe('US');
    expect(normalizeZohoBooksDomain('eu')).toBe('EU');
    expect(normalizeZohoBooksDomain(undefined)).toBe('IN');

    const config = loadZohoBooksConfig({
      ZOHO_BOOKS_ORG_ID: '60012345678',
      ZOHO_BOOKS_CLIENT_ID: '1000.test',
      ZOHO_BOOKS_CLIENT_SECRET: 'secret-value',
      ZOHO_BOOKS_REFRESH_TOKEN: '1000.refresh',
      ZOHO_BOOKS_DOMAIN: 'IN',
    });
    expect(config.apiBaseUrl).toBe('https://www.zohoapis.in/books/v3');
    expect(config.accountsBaseUrl).toBe('https://accounts.zoho.in');

    const status = evaluateZohoBooksConfig(config);
    expect(status.configured).toBe(true);
    expect(status.hasOAuthRefreshFlow).toBe(true);
    expect(status.missingVars).toEqual([]);
  });

  it('reports missing variables cleanly when unconfigured', () => {
    const status = evaluateZohoBooksConfig(loadZohoBooksConfig({}));
    expect(status.configured).toBe(false);
    expect(status.missingVars).toEqual([
      'ZOHO_BOOKS_ORG_ID',
      'ZOHO_BOOKS_CLIENT_ID',
      'ZOHO_BOOKS_CLIENT_SECRET',
      'ZOHO_BOOKS_REFRESH_TOKEN',
    ]);
  });

  it('validates invoice IDs strictly against path traversal characters', () => {
    expect(isValidZohoBooksInvoiceId('293847293847293')).toBe(true);
    expect(isValidZohoBooksInvoiceId('../contacts')).toBe(false);
    expect(isValidZohoBooksInvoiceId('abc/123')).toBe(false);
  });
});


describe('Authentication error copy', () => {
  it('does not expose provider diagnostics or distinguish unknown accounts from wrong passwords', () => {
    expect(mapFirebaseAuthError({ code: 'auth/operation-not-allowed' }, 'email')).not.toContain('Firebase');
    expect(mapFirebaseAuthError({ message: 'internal configuration detail' }, 'google')).not.toContain('internal');
    expect(mapFirebaseAuthError({ code: 'auth/user-not-found' }, 'email')).toBe(mapFirebaseAuthError({ code: 'auth/wrong-password' }, 'email'));
  });
});
