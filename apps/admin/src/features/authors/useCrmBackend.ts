import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ConnectedAuthorRegistrationAdapter,
  ConnectedCrmAdapter,
  RepositoryAdapterError,
} from '../../backend/repositories';
import type {
  AddCrmLeadConsultationInputV1,
  CanonicalAuthorIdentityMappingV1,
  ConvertLeadToAuthorInputV1,
  ConvertLeadToAuthorResultV1,
  CreateCrmLeadInputV1,
  CreateOfflineAuthorRegistrationInputV1,
  CrmLeadDocumentV1,
  CrmLeadStageV1,
  LinkLeadPublishingRequestInputV1,
  OfflineAuthorRegistrationResultV1,
  UpdateCrmLeadInputV1,
} from '../../backend/contracts';

import { publishingApiUrl } from '../../backend/publishingOperations';

export function resolveCrmApiBaseUrl(): string | null {
  return publishingApiUrl();
}

function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

export interface UseCrmBackendOptions {
  enabled: boolean;
  apiBaseUrl?: string | null;
  getBearerToken?: () => Promise<string | null>;
}

export function useCrmBackend({
  enabled,
  apiBaseUrl,
  getBearerToken,
}: UseCrmBackendOptions) {
  const resolvedBaseUrl = apiBaseUrl !== undefined ? apiBaseUrl : resolveCrmApiBaseUrl();

  const crmAdapter = useMemo(
    () =>
      new ConnectedCrmAdapter({
        apiBaseUrl: resolvedBaseUrl,
        getBearerToken,
      }),
    [resolvedBaseUrl, getBearerToken],
  );

  const registrationAdapter = useMemo(
    () =>
      new ConnectedAuthorRegistrationAdapter({
        apiBaseUrl: resolvedBaseUrl,
        getBearerToken,
      }),
    [resolvedBaseUrl, getBearerToken],
  );

  const isConnected = enabled && crmAdapter.isConfigured;

  const [leads, setLeads] = useState<CrmLeadDocumentV1[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [identityByAuthorId, setIdentityByAuthorId] = useState<
    Record<string, CanonicalAuthorIdentityMappingV1>
  >({});

  const loadLeads = useCallback(
    async (opts: { cursor?: string | null; append?: boolean } = {}) => {
      if (!isConnected) return;
      setLoading(true);
      setError(null);
      try {
        const res = await crmAdapter.listLeads({
          limit: 20,
          cursor: opts.cursor ?? null,
          stage:
            stageFilter !== 'all' && stageFilter !== 'due'
              ? (stageFilter as CrmLeadStageV1)
              : undefined,
          followUpDue: stageFilter === 'due' ? true : undefined,
          search: searchQuery.trim() || undefined,
        });
        setLeads((prev) => (opts.append ? [...prev, ...res.items] : res.items));
        setNextCursor(res.nextCursor);
      } catch (err) {
        const msg =
          err instanceof RepositoryAdapterError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Unable to load enquiries.';
        setError(msg);
      } finally {
        setLoading(false);
      }
    },
    [isConnected, crmAdapter, stageFilter, searchQuery],
  );

  useEffect(() => {
    if (!isConnected) return;
    void loadLeads({ append: false });
  }, [isConnected, loadLeads]);

  const upsertLeadInList = useCallback((lead: CrmLeadDocumentV1) => {
    setLeads((prev) => {
      const idx = prev.findIndex((item) => item.id === lead.id);
      if (idx === -1) return [lead, ...prev];
      const copy = [...prev];
      copy[idx] = lead;
      return copy;
    });
  }, []);

  const createLead = useCallback(
    async (input: CreateCrmLeadInputV1): Promise<CrmLeadDocumentV1> => {
      setSaving(true);
      setError(null);
      try {
        const res = await crmAdapter.createLead(input, {
          idempotencyKey: makeIdempotencyKey('crm-lead'),
        });
        upsertLeadInList(res.lead);
        return res.lead;
      } finally {
        setSaving(false);
      }
    },
    [crmAdapter, upsertLeadInList],
  );

  const updateLead = useCallback(
    async (leadId: string, input: UpdateCrmLeadInputV1): Promise<CrmLeadDocumentV1> => {
      setSaving(true);
      setError(null);
      try {
        const updated = await crmAdapter.updateLead(leadId, input);
        upsertLeadInList(updated);
        return updated;
      } finally {
        setSaving(false);
      }
    },
    [crmAdapter, upsertLeadInList],
  );

  const addConsultation = useCallback(
    async (
      leadId: string,
      input: AddCrmLeadConsultationInputV1,
    ): Promise<CrmLeadDocumentV1> => {
      setSaving(true);
      setError(null);
      try {
        const updated = await crmAdapter.addConsultation(leadId, input);
        upsertLeadInList(updated);
        return updated;
      } finally {
        setSaving(false);
      }
    },
    [crmAdapter, upsertLeadInList],
  );

  const linkPublishingRequest = useCallback(
    async (
      leadId: string,
      input: LinkLeadPublishingRequestInputV1,
    ): Promise<CrmLeadDocumentV1> => {
      setSaving(true);
      setError(null);
      try {
        const updated = await crmAdapter.linkPublishingRequest(leadId, input);
        upsertLeadInList(updated);
        return updated;
      } finally {
        setSaving(false);
      }
    },
    [crmAdapter, upsertLeadInList],
  );

  const convertLead = useCallback(
    async (
      leadId: string,
      input: ConvertLeadToAuthorInputV1,
    ): Promise<ConvertLeadToAuthorResultV1> => {
      setSaving(true);
      setError(null);
      try {
        const result = await crmAdapter.convertLeadToAuthor(leadId, input, {
          idempotencyKey: makeIdempotencyKey('crm-convert'),
        });
        upsertLeadInList(result.lead);
        setIdentityByAuthorId((prev) => ({
          ...prev,
          [result.author.id]: result.identityMapping,
        }));
        return result;
      } finally {
        setSaving(false);
      }
    },
    [crmAdapter, upsertLeadInList],
  );

  const registerOfflineAuthor = useCallback(
    async (
      input: CreateOfflineAuthorRegistrationInputV1,
    ): Promise<OfflineAuthorRegistrationResultV1> => {
      setSaving(true);
      setError(null);
      try {
        const result = await registrationAdapter.registerOfflineAuthor(input, {
          idempotencyKey: makeIdempotencyKey('offline-reg'),
        });
        setIdentityByAuthorId((prev) => ({
          ...prev,
          [result.author.id]: result.identityMapping,
        }));
        return result;
      } finally {
        setSaving(false);
      }
    },
    [registrationAdapter],
  );

  const fetchIdentityMapping = useCallback(
    async (authorId: string): Promise<CanonicalAuthorIdentityMappingV1 | null> => {
      if (!isConnected) return null;
      try {
        const mapping = await crmAdapter.getIdentityMapping(authorId);
        setIdentityByAuthorId((prev) => ({ ...prev, [authorId]: mapping }));
        return mapping;
      } catch {
        return null;
      }
    },
    [isConnected, crmAdapter],
  );

  return {
    isConnected,
    crmAdapter,
    registrationAdapter,
    leads,
    nextCursor,
    loading,
    saving,
    error,
    stageFilter,
    setStageFilter,
    searchQuery,
    setSearchQuery,
    loadLeads,
    createLead,
    updateLead,
    addConsultation,
    linkPublishingRequest,
    convertLead,
    registerOfflineAuthor,
    identityByAuthorId,
    fetchIdentityMapping,
  };
}
