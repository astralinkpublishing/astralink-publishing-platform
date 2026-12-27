import type { User } from 'firebase/auth';

// Firebase can reload the profile after email verification while the cached
// ID token still carries the previous claim. The server decides access.
export async function publishingToken(user: Pick<User, 'emailVerified' | 'getIdTokenResult'>) {
  if (!user.emailVerified) return null;
  let result = await user.getIdTokenResult();
  if (result.claims.email_verified !== true) {
    result = await user.getIdTokenResult(true);
  }
  if (result.claims.email_verified !== true) {
    throw new Error('Email verification is still pending.');
  }
  return result.token;
}
