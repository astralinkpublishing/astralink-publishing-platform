import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('Astralink split app navigation', () => {
  it('forwards a secure invitation fragment and only its relevant query parameters', async () => {
    vi.stubEnv('VITE_ASTRALINK_AUTHOR_ORIGIN', 'https://author.example.test');
    const { movedPageUrl } = await import('../../src/lib/splitNavigation');
    const oldLink = new URL('https://publishing.example.test/agreement?id=AST123&next=https://wrong.example.test#invite=test-only-value');
    expect(movedPageUrl('agreement', oldLink)).toBe('https://author.example.test/agreement?id=AST123#invite=test-only-value');
  });

  it('preserves legacy agreement query aliases and public author profile slugs', async () => {
    vi.stubEnv('VITE_ASTRALINK_AUTHOR_ORIGIN', 'https://author.example.test');
    vi.stubEnv('VITE_ASTRALINK_BOOKSTORE_ORIGIN', 'https://books.example.test');
    const { movedPageUrl,isMovedPage } = await import('../../src/lib/splitNavigation');
    expect(movedPageUrl('agreement', new URL('https://publishing.example.test/#/agreement?ref=AST123&token=test')))
      .toBe('https://author.example.test/agreement?ref=AST123&token=test');
    expect(isMovedPage('authors')).toBe(false);
  });

  it('requires a valid HTTPS origin and rejects same-origin redirects and encoded traversal', async () => {
    vi.stubEnv('VITE_ASTRALINK_ADMIN_ORIGIN', 'https://publishing.example.test');
    vi.stubEnv('VITE_ASTRALINK_AUTHOR_ORIGIN', 'https://author.example.test');
    vi.stubEnv('VITE_ASTRALINK_BOOKSTORE_ORIGIN', 'https://books.example.test');
    const { appOrigin, movedPageUrl } = await import('../../src/lib/splitNavigation');
    expect(appOrigin('https://someone@example.test')).toBeNull();
    expect(appOrigin('https://example.test/extra')).toBeNull();
    expect(appOrigin('http://example.test')).toBeNull();
    expect(movedPageUrl('admin', new URL('https://publishing.example.test/mission-control'))).toBeNull();
    expect(movedPageUrl('agreement', new URL('https://publishing.example.test/agreement/a%2f..'))).toBe('https://author.example.test/agreement');
  });
});
