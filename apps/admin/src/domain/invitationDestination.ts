// Only a mounted Admin sharing Main's verified HTTPS API can infer the
// account path. Never copy the current query, hash or invitation credentials.
export function invitationDestination(configured:string, base:string, api:string|null, origin:string) {
  try {
    if (configured.trim()) {
      const url = new URL(configured);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
      return url.href;
    }
    if (base !== '/admin/' || !origin || api !== origin) return null;
    const url = new URL(origin);
    if (url.protocol !== 'https:' || url.origin !== origin) return null;
    return origin + '/account?accountTab=agreements';
  } catch {
    return null;
  }
}
