// Adapters append /api/v1 themselves. Never send an ID token to an insecure hosted URL.
export function publishingOrigin(value?: string): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
    const path = url.pathname.replace(/\/+$/, '');
    if (path && path !== '/api/v1') return null;
    return url.origin;
  } catch {
    return null;
  }
}
