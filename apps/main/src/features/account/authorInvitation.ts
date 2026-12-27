import { isSyntheticMobileEmail } from '../../lib/authIdentifiers';

type Identity = {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
};

export async function linkAuthorInvitation(user: Identity, origin: string,
  invitationId: string, invitationToken: string, key: string, signal: AbortSignal) {
  if (!user.emailVerified || !user.email || isSyntheticMobileEmail(user.email)) {
    throw new Error('Verify the invited email address first.');
  }
  if (!invitationId.trim() || !invitationToken.trim()) throw new Error('Enter both invitation details.');
  const token = await user.getIdToken(true);
  const result = await fetch(origin.replace(/\/$/, '') + '/api/v1/author-invitations/accept', {
    method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store', signal,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'Idempotency-Key': key },
    body: JSON.stringify({ invitationId: invitationId.trim(), invitationToken: invitationToken.trim() }),
  });
  if (!result.ok) throw new Error('Check the invitation details and signed-in email, or ask for a new invitation.');
  const data = await result.json();
  if (data?.accepted !== true || data.firebaseUid !== user.uid || !data.authorId) {
    throw new Error('Account link could not be confirmed.');
  }
  // Linking only proves ownership. The publishing API decides workspace eligibility.
}
