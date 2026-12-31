import type { PageId } from '../data/publishingData';

export const pagePaths: Record<PageId, string> = {
  home: '/', plans: '/plans', bookstore: '/bookstore/', authors: '/authors',
  process: '/process', about: '/about', faq: '/faq', contact: '/contact',
  publish: '/publish', account: '/account', portal: '/author-portal', admin: '/mission-control',
  agreement: '/agreement', privacy: '/privacy', terms: '/terms', verify: '/verify',
  'writing-challenges': '/writing-challenges',
};

export const movedApps = {
  portal: { name: 'Author Portal', origin: import.meta.env.VITE_ASTRALINK_AUTHOR_ORIGIN },
  agreement: { name: 'Publishing Agreements', origin: import.meta.env.VITE_ASTRALINK_AUTHOR_ORIGIN },
  admin: { name: 'Admin Workspace', origin: import.meta.env.VITE_ASTRALINK_ADMIN_ORIGIN },
} satisfies Partial<Record<PageId, { name: string; origin: string | undefined }>>;

export type MovedPage = keyof typeof movedApps;

export function isMovedPage(page: PageId): page is MovedPage {
  return Object.hasOwn(movedApps, page);
}

export function appOrigin(value: string | undefined) {
  try {
    const url = new URL(value?.trim() ?? '');
    return url.protocol === 'https:' && url.pathname === '/' && !url.username &&
      !url.password && !url.search && !url.hash ? url.origin : null;
  } catch {
    return null;
  }
}

export function movedPageUrl(page: MovedPage, current: URL) {
  const origin = appOrigin(movedApps[page].origin);
  if (!origin || origin === current.origin) return null;
  const target = new URL(pagePaths[page], origin);
  if (page === 'agreement') {
    const normalized = current.pathname.replace(/\/+$/, '');
    const legacy = current.hash.match(/^#\/?agreement\/([^/?#]+)(?:[?#]|$)/i);
    const suffix = normalized.startsWith(pagePaths[page] + '/')
      ? normalized.slice(pagePaths[page].length + 1)
      : legacy?.[1];
    if (suffix) {
      try {
        const segment = decodeURIComponent(suffix);
        if (segment && segment !== '.' && segment !== '..' && !/[\\/]/.test(segment)) {
          target.pathname += '/' + encodeURIComponent(segment);
        }
      } catch {
        // Malformed legacy paths fall back to the app's landing page.
      }
    }
  }
  if (page === 'agreement') {
    const hashQuery = new URLSearchParams(current.hash.split('?')[1]);
    for (const key of ['id', 'ref', 'agreement', 'token']) {
      const value = current.searchParams.get(key) ?? hashQuery.get(key);
      if (value) target.searchParams.set(key, value);
    }
    // Secure invitations deliberately carry the secret in the fragment.
    const invite = new URLSearchParams(current.hash.slice(1)).get('invite');
    if (invite) target.hash = new URLSearchParams({ invite }).toString();
  }
  return target.href;
}

export function navigateOutsideApp(page: PageId) {
  const origin = isMovedPage(page)
    ? appOrigin(movedApps[page].origin)
    : appOrigin(import.meta.env.VITE_ASTRALINK_PUBLISHING_ORIGIN);
  const publishing = appOrigin(import.meta.env.VITE_ASTRALINK_PUBLISHING_ORIGIN) ?? 'https://astralink.in';
  window.location.assign(new URL(pagePaths[page], origin ?? publishing));
}
