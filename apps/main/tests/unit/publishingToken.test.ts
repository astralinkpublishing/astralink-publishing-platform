import type { IdTokenResult } from 'firebase/auth';
import { describe, expect, it, vi } from 'vitest';
import { publishingToken } from '../../src/features/account/publishingToken';

function session() {
  const getIdTokenResult = vi.fn<(force?: boolean) => Promise<IdTokenResult>>();
  return { emailVerified: true, getIdTokenResult };
}
function result(token: string, verified?: boolean) {
  return { token, claims: { email_verified: verified } } as unknown as IdTokenResult;
}

describe('publishing reads after email verification', () => {
  it('skips protected reads for an unverified profile', async () => {
    const user = session();
    user.emailVerified = false;
    expect(await publishingToken(user)).toBeNull();
    expect(user.getIdTokenResult).not.toHaveBeenCalled();
  });

  it('reuses an up-to-date token', async () => {
    const user = session();
    user.getIdTokenResult.mockResolvedValue(result('current', true));
    expect(await publishingToken(user)).toBe('current');
    expect(user.getIdTokenResult.mock.calls).toEqual([[]]);
  });

  it('refreshes once when the profile has overtaken the token', async () => {
    const user = session();
    user.getIdTokenResult.mockResolvedValueOnce(result('old', false))
      .mockResolvedValueOnce(result('new', true));
    expect(await publishingToken(user)).toBe('new');
    expect(user.getIdTokenResult.mock.calls).toEqual([[], [true]]);
  });

  it('withholds the token if verification is still missing', async () => {
    const user = session();
    user.getIdTokenResult.mockResolvedValue(result('old'));
    await expect(publishingToken(user)).rejects.toThrow(/verification/);
    expect(user.getIdTokenResult).toHaveBeenCalledTimes(2);
  });

  it('never falls back to a stale token after a refresh failure', async () => {
    const user = session();
    user.getIdTokenResult.mockResolvedValueOnce(result('old', false))
      .mockRejectedValueOnce(new Error('offline'));
    await expect(publishingToken(user)).rejects.toThrow('offline');
  });
});
