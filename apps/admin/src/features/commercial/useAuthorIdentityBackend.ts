import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  ActivateAuthorWorkspaceInputV1,
  AuthorAccountOverviewV1,
  AuthorWorkspaceLifecycleReasonInputV1,
  BackendAuditEventDocumentV1,
  IssueAuthorInvitationInputV1,
  LinkVerifiedCustomerAccountInputV1,
} from '../../backend/contracts.ts';
import {
  ConnectedAuthorIdentityAdapter,
  RepositoryAdapterError,
} from '../../backend/repositories.ts';
import { publishingApiUrl } from '../../backend/publishingOperations.ts';

function readApiBaseUrl(): string | null {
  const raw = publishingApiUrl();
  return raw ? raw.replace(/\/+$/, '') : null;
}

function makeIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface UseAuthorIdentityBackendOptions {
  enabled: boolean;
  authorId: string;
  getBearerToken?: () => Promise<string | null>;
}

export function useAuthorIdentityBackend({
  enabled,
  authorId,
  getBearerToken,
}: UseAuthorIdentityBackendOptions) {
  const apiBaseUrl = useMemo(() => readApiBaseUrl(), []);
  const adapter = useMemo(
    () =>
      new ConnectedAuthorIdentityAdapter({
        apiBaseUrl,
        getBearerToken,
      }),
    [apiBaseUrl, getBearerToken],
  );

  const isConnected = enabled && adapter.isConfigured;

  const [overview, setOverview] = useState<AuthorAccountOverviewV1 | null>(null);
  const [auditEvents, setAuditEvents] = useState<BackendAuditEventDocumentV1[]>([]);
  const [lastIssuedInvite, setLastIssuedInvite] = useState<{
    invitationId: string;
    token: string;
    expiresAt: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (!isConnected || !authorId) return;
    setLoading(true);
    setError('');
    setError('');
    try {
      const [ov, events] = await Promise.all([
        adapter.getAuthorAccountOverview(authorId),
        adapter.listAuditEvents(authorId).catch(() => []),
      ]);
      setOverview(ov);
      setAuditEvents(events);
    } catch (err) {
      setOverview(null);
      setAuditEvents([]);
      setError(
        err instanceof RepositoryAdapterError
          ? err.message
          : 'Unable to load central identity status.',
      );
    } finally {
      setLoading(false);
    }
  }, [adapter, authorId, isConnected]);

  useEffect(() => {
    setLastIssuedInvite(null);
    if (!isConnected) {
      setOverview(null);
      setAuditEvents([]);
      setError('');
      return;
    }
    void refresh();
  }, [authorId, isConnected, refresh]);

  const runMutation = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | null> => {
      if (!isConnected) return null;
      setSubmitting(true);
      setError('');
      try {
        const res = await fn();
        await refresh();
        return res;
      } catch (err) {
        setError(
          err instanceof RepositoryAdapterError
            ? err.message
            : 'Identity operation failed.',
        );
        return null;
      } finally {
        setSubmitting(false);
      }
    },
    [isConnected, refresh],
  );

  const issueInvitation = useCallback(
    async (input: IssueAuthorInvitationInputV1) => {
      setLastIssuedInvite(null);
      const result = await runMutation(() =>
        adapter.issueInvitation(authorId, input, {
          idempotencyKey: makeIdempotencyKey('invite'),
        }),
      );
      if (result?.invitationToken) {
        setLastIssuedInvite({
          invitationId: result.invitation.id,
          token: result.invitationToken,
          expiresAt: result.invitation.expiresAt,
        });
      }
      return result;
    },
    [adapter, authorId, runMutation],
  );

  const revokeInvitation = useCallback(
    async (invitationId: string, reason: string) => {
      setLastIssuedInvite(null);
      return runMutation(() => adapter.revokeInvitation(invitationId, reason));
    },
    [adapter, runMutation],
  );

  const linkVerifiedCustomer = useCallback(
    async (input: LinkVerifiedCustomerAccountInputV1) =>
      runMutation(() =>
        adapter.linkVerifiedCustomer(authorId, input, {
          idempotencyKey: makeIdempotencyKey('customer'),
        }),
      ),
    [adapter, authorId, runMutation],
  );

  const activateWorkspace = useCallback(
    async (input: ActivateAuthorWorkspaceInputV1) =>
      runMutation(() =>
        adapter.activateWorkspace(authorId, input, {
          idempotencyKey: makeIdempotencyKey('activate'),
        }),
      ),
    [adapter, authorId, runMutation],
  );

  const suspendWorkspace = useCallback(
    async (input: AuthorWorkspaceLifecycleReasonInputV1) =>
      runMutation(() =>
        adapter.suspendWorkspace(authorId, input, {
          idempotencyKey: makeIdempotencyKey('suspend'),
        }),
      ),
    [adapter, authorId, runMutation],
  );

  const revokeWorkspace = useCallback(
    async (input: AuthorWorkspaceLifecycleReasonInputV1) =>
      runMutation(() =>
        adapter.revokeWorkspace(authorId, input, {
          idempotencyKey: makeIdempotencyKey('revoke'),
        }),
      ),
    [adapter, authorId, runMutation],
  );

  const reactivateWorkspace = useCallback(
    async (input: AuthorWorkspaceLifecycleReasonInputV1) =>
      runMutation(() =>
        adapter.reactivateWorkspace(authorId, input, {
          idempotencyKey: makeIdempotencyKey('reactivate'),
        }),
      ),
    [adapter, authorId, runMutation],
  );

  return {
    isConnected,
    overview,
    auditEvents,
    lastIssuedInvite,
    clearLastIssuedInvite: () => setLastIssuedInvite(null),
    loading,
    submitting,
    error,
    refresh,
    issueInvitation,
    revokeInvitation,
    linkVerifiedCustomer,
    activateWorkspace,
    suspendWorkspace,
    revokeWorkspace,
    reactivateWorkspace,
  };
}
