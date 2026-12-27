import { afterEach, expect, it, vi } from 'vitest';
import { linkAuthorInvitation } from '../../src/features/account/authorInvitation';
const user = { uid: 'A', email: 'user@example.test', emailVerified: true, getIdToken: async () => 'verified' };
const args = ['https://api.example/', ' inv ', ' code ', 'once', new AbortController().signal] as const;
afterEach(() => vi.unstubAllGlobals());

it('submits only invitation details, never grants access from a linked account', async () => {
  const post = vi.fn().mockResolvedValue(Response.json({ accepted: true, firebaseUid: 'A', authorId: 'AUTH1' }));
  vi.stubGlobal('fetch', post);
  expect(await linkAuthorInvitation(user, ...args)).toBeUndefined();
  expect(post).toHaveBeenCalledWith('https://api.example/api/v1/author-invitations/accept', expect.objectContaining({
    method: 'POST', redirect: 'error', credentials: 'omit', body: JSON.stringify({invitationId:'inv', invitationToken:'code'}),
    headers: expect.objectContaining({Authorization:'Bearer verified','Idempotency-Key':'once'}),
  }));
});
it('requires a verified identity before sending an invitation', async () => {
  const post = vi.fn();
  vi.stubGlobal('fetch', post);
  await expect(linkAuthorInvitation({...user,emailVerified:false}, ...args)).rejects.toThrow();
  expect(post).not.toHaveBeenCalled();
});
it('rejects mismatched identities, incomplete responses and expired invitations', async () => {
  for (const result of [Response.json({accepted:true, firebaseUid:'B', authorId:'AUTH1'}),Response.json({}),new Response('',{status:403})]) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(result));
    await expect(linkAuthorInvitation(user,...args)).rejects.toThrow();
  }
});
