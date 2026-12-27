import { describe, expect, it } from 'vitest';
import { canonicalMountedAuthorHref, mountedPublishingStart, readPublishingPlan, safePublishingReturn } from '../../src/lib/unifiedAccountRoutes';
const origin = 'https://preview.astralink.in';
const target = { apiUrl: origin, authorPortalUrl: origin + '/author-portal/' };
describe('one mounted publishing intake', () => {
  it('preserves the selected plan through the central sign-in return', () => {
    const href = mountedPublishingStart(target, origin, 'internal_test_v1');
    expect(href).toBe('/account/publishing/?section=plans&plan=internal_test_v1');
    expect(safePublishingReturn(href!, origin)).toBe(href);
    expect(readPublishingPlan(new URL(href!, origin).search)).toBe('internal_test_v1');
  });
  it('keeps separate staging and production release gates', () => {
    expect(mountedPublishingStart(null, origin, 'Nova')).toBeNull();
    expect(mountedPublishingStart({...target,apiUrl:'https://api.astralink.in'},origin,'Nova')).toBeNull();
    expect(mountedPublishingStart({...target,authorPortalUrl:'https://author.astralink.in'},origin,'Nova')).toBeNull();
  });
  it('canonicalizes only the mounted document entry and preserves query and fragment', () => {
    expect(canonicalMountedAuthorHref('/author-portal/','?section=agreements','#invite=opaque')).toBe('/account/publishing/?section=agreements#invite=opaque');
    expect(canonicalMountedAuthorHref('/author-portal/assets/app.js','','')).toBeNull();
    expect(readPublishingPlan('?section=plans&plan=https%3A%2F%2Fevil.example')).toBeUndefined();
  });
});
