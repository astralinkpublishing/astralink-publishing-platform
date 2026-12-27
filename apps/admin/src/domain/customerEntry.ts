// Staff and independent builds may use a separate host. Only build configuration
// can choose the Main origin. Never forward a token, staff hash or arbitrary next URL.
export function customerEntry(configured: string | undefined, mounted: boolean, search = '') {
  let origin = '';
  if (!mounted) {
    if (!configured?.trim()) return null;
    try {
      const url = new URL(configured);
      if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' ||
        url.search || url.hash) return null;
      origin = url.origin;
    } catch { return null; }
  }
  const params = new URLSearchParams(search);
  const section = params.get('section');
  if (!section || !['agreements','projects','payments','royalties','documents','plans','support','profile'].includes(section)) {
    return origin + '/account';
  }
  const target = new URLSearchParams({section});
  const key = section === 'plans' ? 'plan' : section === 'projects' ? 'project' : null;
  if (key) {
    const id = params.get(key);
    if (id && /^[a-zA-Z0-9_-]{1,128}$/.test(id)) target.set(key, id);
  }
  return origin + '/account/publishing/?' + target.toString();
}

// Presentation only. Staff access still requires the verified Firebase role.
export function mountedStaffGate(pathname: string, session: {
  signedIn: boolean;
  isAdmin: boolean;
  preview: boolean;
}) {
  if (session.preview || session.isAdmin || !/^\/admin(?:\/|$)/.test(pathname)) return null;
  return session.signedIn ? 'switch' : 'sign-in';
}
