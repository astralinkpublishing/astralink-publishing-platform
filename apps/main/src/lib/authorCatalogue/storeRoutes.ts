// Shared by Vite and the browser; no hosting decision is hard-coded.
export function normalizeStoreBase(value: string | undefined): '/' | '/bookstore/' {
  const normalized = (value || '/').trim();
  if (normalized === '/') return '/';
  if (normalized === '/bookstore' || normalized === '/bookstore/') return '/bookstore/';
  throw new Error('Bookstore mount path must be / or /bookstore/.');
}
export function storePath(base: string, page: 'bookstore' | 'authors' | 'books' | 'wishlist' | 'cart' | 'checkout' | 'account', slug?: string): string {
  const mount = normalizeStoreBase(base);
  if (page === 'bookstore') return mount === '/' ? '/bookstore' : mount;
  return mount + page + (slug ? '/' + encodeURIComponent(slug) : '');
}
export function parseStoreRoute(path: string, base: string): { page: 'bookstore' | 'authors' | 'books' | 'wishlist' | 'cart' | 'checkout' | 'account' | 'not-found'; slug?: string } {
  const mount = normalizeStoreBase(base);
  const clean = path.replace(/\/+$/, '') || '/';
  const prefix = mount === '/' ? '' : mount.slice(0, -1);
  if (prefix && clean !== prefix && !clean.startsWith(prefix + '/')) return { page: 'not-found' };
  const local = clean.slice(prefix.length) || '/';
  if (local === '/' || (mount === '/' && local === '/bookstore')) return { page: 'bookstore' };
  if(local==='/wishlist')return {page:'wishlist'};
  if(local==='/cart')return {page:'cart'};
  if(local==='/checkout')return {page:'checkout'};
  const account = /^\/account(?:\/(overview|profile|addresses|orders|tracking|invoices))?$/.exec(local);
  if(account)return {page:'account',slug:account[1]};
  const product = /^\/books\/([^/]+)$/.exec(local);
  if (product) return {page:'books',slug:product[1]};
  const match = /^\/authors(?:\/([^/]+))?$/.exec(local);
  return match ? { page: 'authors', slug: match[1] } : { page: 'not-found' };
}
export function storeAsset(path: string, base: string): string {
  const mount = normalizeStoreBase(base);
  return path.startsWith('/assets/') ? mount + path.slice(1) : path;
}
