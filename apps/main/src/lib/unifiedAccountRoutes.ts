/** Only author account sections can be opened from saved links. */
export const ACCOUNT_PUBLISHING_PATH = '/account/publishing/';
export const LEGACY_PUBLISHING_PATH = '/author-portal/';

export const publishingTabs = ['overview', 'agreements', 'projects', 'challenges', 'payments', 'royalties', 'documents', 'plans', 'support', 'profile'] as const;
export type PublishingTab = typeof publishingTabs[number];

export function resolvePublishingBase(configured?: string | null, origin = typeof window === 'undefined' ? '' : window.location.origin): string {
  if (!configured || configured === '/author-portal' || configured === LEGACY_PUBLISHING_PATH) return ACCOUNT_PUBLISHING_PATH;
  if (origin) {
    try {
      const url = new URL(configured, origin);
      if (url.origin === origin && /^\/author-portal\/?$/.test(url.pathname) && !url.search && !url.hash) return ACCOUNT_PUBLISHING_PATH;
    } catch { /* Preserve explicit configured target for existing configuration validation. */ }
  }
  return configured;
}

export function publishingSectionHref(base: string, section: PublishingTab, projectId?: string, agreementId?: string): string {
  const relative = base.startsWith('/') && !base.startsWith('//');
  const url = new URL(base, 'https://account.invalid');
  url.searchParams.set('section', section);
  if ((section === 'agreements' || section === 'payments') && agreementId && /^[\w-]{1,128}$/.test(agreementId)) {
    url.searchParams.set('agreement', agreementId);
  }
  if (projectId) url.searchParams.set('project', projectId);
  return relative ? url.pathname + url.search + url.hash : url.href;
}

export function readPublishingAgreement(search: string): string | undefined {
  const params = new URLSearchParams(search);
  const section = params.get('section');
  const ids = params.getAll('agreement');
  return (section === 'agreements' || section === 'payments') && ids.length === 1 && /^[\w-]{1,128}$/.test(ids[0])
    ? ids[0] : undefined;
}

export function readPublishingTab(search: string): PublishingTab {
  const params = new URLSearchParams(search);
  const value = params.get('section');
  if (value && (publishingTabs as readonly string[]).includes(value)) return value as PublishingTab;
  return params.get('project') ? 'projects' : 'overview';
}

export type AccountTab = 'overview' | 'agreements' | 'publishing' | 'documents' | 'profile';
export function readAccountTab(search: string): AccountTab {
  const value = new URLSearchParams(search).get('accountTab');
  return value === 'agreements' || value === 'publishing' || value === 'documents' || value === 'profile' ? value : 'overview';
}

export function accountTabHref(tab: AccountTab): string {
  return tab === 'overview' ? '/account' : '/account?accountTab=' + tab;
}

/** Only local, allowlisted account publishing routes can be used as a login return target. */
export function safePublishingReturn(raw: string, origin: string): string | null {
  if (!raw.startsWith('/') || raw.startsWith('//') || /[\\\r\n]/.test(raw)) return null;
  try {
    const url = new URL(raw, origin);
    if (url.origin !== origin) return null;
    if (url.pathname === '/account/publishing' || url.pathname === ACCOUNT_PUBLISHING_PATH ||
        url.pathname === '/author-portal' || url.pathname === LEGACY_PUBLISHING_PATH) {
      return ACCOUNT_PUBLISHING_PATH + url.search + url.hash;
    }
    // Preserve safe legacy subpaths until the compatibility migration is complete.
    if (url.pathname.startsWith(LEGACY_PUBLISHING_PATH)) return url.pathname + url.search + url.hash;
  } catch { /* Invalid return target. */ }
  return null;
}

/** Same-origin development intake uses the existing mounted Author application. */
export function mountedPublishingStart(target: {apiUrl:string;authorPortalUrl:string}|null, origin:string, planId?:string):string|null {
  if (!target || !origin) return null;
  try {
    const api = new URL(target.apiUrl), portal = new URL(target.authorPortalUrl);
    if (api.origin !== origin || portal.origin !== origin || !/^\/author-portal\/?$/.test(portal.pathname)) return null;
    return publishingPlanHref(planId);
  } catch { return null; }
}
export function publishingPlanHref(planId?: string, promoCode?: string): string {
  const params = new URLSearchParams({section:'plans'});
  if (planId && /^[A-Za-z0-9_-]{1,128}$/.test(planId)) params.set('plan',planId);
  if (promoCode && /^[A-Z0-9][A-Z0-9_-]{2,31}$/i.test(promoCode.trim())) params.set('promo',promoCode.trim().toUpperCase());
  return ACCOUNT_PUBLISHING_PATH + '?' + params;
}
export function readPublishingPlan(search:string):string|undefined {
  const params=new URLSearchParams(search), id=params.get('plan')??'';
  return params.get('section')==='plans' && /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : undefined;
}
export function canonicalMountedAuthorHref(path:string,search:string,hash:string):string|null {
  return /^\/author-portal\/?$/.test(path) ? ACCOUNT_PUBLISHING_PATH+search+hash : null;
}

export const agreementInbox = '/account?accountTab=agreements';
export function planStartHref(id?:string) {
  if (!id || !/^[a-z0-9_-]{1,32}$/i.test(id) || id === 'unsure') return '/plans';
  return '/publish?plan=' + id.toLowerCase() + '&mode=buy';
}

// Use the same /account document as direct login. A fragment keeps the
// destination in this tab and out of HTTP requests and shared caches.
export function publishingSignInHref(target: string, origin: string): string {
  const safe = safePublishingReturn(target, origin);
  return safe ? '/account#publishing-return=' + encodeURIComponent(safe) : '/account';
}

export function publishingSignInReturn(source: Pick<Location, 'pathname'|'search'|'hash'|'origin'>): string|null {
  if (source.pathname !== '/account' && source.pathname !== '/account/') return null;
  const query = new URLSearchParams(source.search);
  const values = query.has('next') ? query.getAll('next')
    : new URLSearchParams(source.hash.slice(1)).getAll('publishing-return');
  return values.length === 1 ? safePublishingReturn(values[0].trim(), source.origin) : null;
}
