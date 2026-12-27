import { describe, it, expect } from 'vitest';
import { ACCOUNT_PUBLISHING_PATH, resolvePublishingBase, publishingSectionHref, safePublishingReturn, readPublishingTab, readAccountTab } from '../../src/lib/unifiedAccountRoutes';

describe('UA01 unified account routes', () => {
  const origin = 'https://astralink.in';
  it('moves same-origin publishing links into My Account but preserves external staging targets', () => {
    expect(resolvePublishingBase()).toBe(ACCOUNT_PUBLISHING_PATH);
    expect(resolvePublishingBase(origin + '/author-portal/', origin)).toBe(ACCOUNT_PUBLISHING_PATH);
    expect(resolvePublishingBase('https://staging.example/author-portal/', origin)).toBe('https://staging.example/author-portal/');
  });
  it('keeps section and project parameters on the publishing link', () => {
    expect(publishingSectionHref(ACCOUNT_PUBLISHING_PATH, 'projects', 'book/1')).toBe('/account/publishing/?section=projects&project=book%2F1');
    expect(readPublishingTab('?section=royalties')).toBe('royalties');
    expect(readPublishingTab('?section=unknown')).toBe('overview');
    expect(readPublishingTab('?project=book1')).toBe('projects');
    expect(readAccountTab('?accountTab=orders')).toBe('overview');
    expect(readAccountTab('?accountTab=wishlist')).toBe('overview');
    expect(readAccountTab('?accountTab=publishing')).toBe('publishing');
    expect(readAccountTab('?accountTab=invalid')).toBe('overview');
  });
  it('accepts only local publishing login-return destinations', () => {
    expect(safePublishingReturn('/author-portal/?section=agreements', origin)).toBe('/account/publishing/?section=agreements');
    expect(safePublishingReturn('/account/publishing/?section=projects&project=x', origin)).toBe('/account/publishing/?section=projects&project=x');
    for (const path of ['//evil.example/author-portal/', 'https://evil.example/author-portal/', '/admin/', '/account/publishing/../../admin/', '/account/publishing/\\evil']) {
      expect(safePublishingReturn(path, origin)).toBeNull();
    }
  });
});
