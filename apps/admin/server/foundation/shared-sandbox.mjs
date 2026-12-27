// This exception is deliberately tied to a single reserved resource set.
export const project = 'spartan-monument-v7cdj';
export const database = 'astralink-sandbox';
export const bucket = project+'-sandbox';
export function sharedTarget(id,production,db) {
  return id===project && production===project && db===database;
}
export function sandboxAuth(auth,env) {
  const ids=(env.ASTRALINK_SANDBOX_UIDS??'').split(',');
  if (!ids.every(uid=>/^[A-Za-z0-9_-]{1,128}$/.test(uid)) ||
      (env.RAZORPAY_TEST_AUTHOR_UID && !ids.includes(env.RAZORPAY_TEST_AUTHOR_UID)))
    throw Error('Explicit sandbox UID list required.');
  function allowed(uid) {
    if (!ids.includes(uid)) throw Error('Account outside sandbox.');
  }
  return {
    async verifyIdToken(token) {
      const decoded=await auth.verifyIdToken(token,true);
      allowed(decoded.uid);
      return decoded;
    },
    async getUser(uid) { allowed(uid); return auth.getUser(uid); }
  };
}
