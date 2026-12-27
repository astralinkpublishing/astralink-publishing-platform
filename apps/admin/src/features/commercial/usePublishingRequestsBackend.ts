import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ConnectedPublishingRequestAdapter,
  RepositoryAdapterError,
  fetchConnectedJson,
} from '../../backend/repositories.ts';
import type {
  AddConsultationInputV1,
  AddNegotiationMessageInputV1,
  ApproveAgreementInputV1,
  BackendAuditEventDocumentV1,
  CancelOrRejectRequestInputV1,
  CreatePublishingRequestInputV1,
  CustomizeAgreementInputV1,
  OpenAgreementRevisionInputV1,
  PublishingRequestDocumentV1,
  PublishingRequestStageV1,
  UpdatePublishingRequestDetailsInputV1,
  UpdatePublishingRequestReviewInputV1,
} from '../../backend/contracts.ts';

export interface StudioPlan {planId:string;version:string;planName:string;basePricePaise:number;includedAuthorCopies:number;royaltyTerms:string;publishingTimeline:string;deliverables:string[]}

export interface UsePublishingRequestsBackendOptions {
  enabled: boolean;
  apiBaseUrl: string | null;
  getBearerToken?: () => Promise<string | null>;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pubreq-${crypto.randomUUID()}`;
  }
  return `pubreq-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function usePublishingRequestsBackend({
  enabled,
  apiBaseUrl,
  getBearerToken,
}: UsePublishingRequestsBackendOptions) {
  const normalizedBaseUrl = apiBaseUrl?.trim().replace(/\/+$/, '') || null;
  const configured = Boolean(normalizedBaseUrl);

  const tokenRef = useRef(getBearerToken);
  tokenRef.current = getBearerToken;

  const adapter = useMemo(
    () =>
      new ConnectedPublishingRequestAdapter({
        apiBaseUrl: normalizedBaseUrl,
        getBearerToken: async () => (tokenRef.current ? tokenRef.current() : null),
      }),
    [normalizedBaseUrl],
  );

  const [items, setItems] = useState<PublishingRequestDocumentV1[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [stageFilter, setStageFilter] = useState<'all' | PublishingRequestStageV1>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState(!configured);
  const [auditByRequestId, setAuditByRequestId] = useState<
    Record<string, BackendAuditEventDocumentV1[]>
  >({});

  const requestSeqRef = useRef(0);

  const fetchList = useCallback(
    async (opts?: { cursor?: string | null; append?: boolean }) => {
      if (!enabled || !configured) {
        setUnavailable(true);
        setItems([]);
        setNextCursor(null);
        return;
      }

      const seq = ++requestSeqRef.current;
      const append = Boolean(opts?.append);
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError('');

      try {
        const res = await adapter.list(null, {
          limit: 20,
          cursor: opts?.cursor ?? undefined,
          stage: stageFilter === 'all' ? undefined : stageFilter,
          search: search.trim() || undefined,
        });
        if (seq !== requestSeqRef.current) return;
        setUnavailable(false);
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setNextCursor(res.nextCursor);
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        if (err instanceof RepositoryAdapterError && err.code === 'BACKEND_UNAVAILABLE') {
          setUnavailable(true);
        }
        setError(err instanceof Error ? err.message : 'Unable to load publishing requests.');
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [adapter, configured, enabled, search, stageFilter],
  );

  useEffect(() => {
    if (!enabled) return;
    if (!configured) {
      setUnavailable(true);
      setItems([]);
      setNextCursor(null);
      setError('');
      return;
    }
    void fetchList();
  }, [configured, enabled, fetchList]);

  const loadAudit = useCallback(
    async (requestId: string) => {
      if (!enabled || !configured || !requestId) return;
      try {
        const events = await adapter.listAuditEvents(null, requestId);
        setAuditByRequestId((prev) => ({ ...prev, [requestId]: events }));
      } catch {
        // Non-blocking; audit read errors should not hide request details.
      }
    },
    [adapter, configured, enabled],
  );

  const upsertItem = useCallback((updated: PublishingRequestDocumentV1) => {
    setItems((prev) => {
      const idx = prev.findIndex((row) => row.id === updated.id);
      if (idx === -1) return [updated, ...prev];
      const next = [...prev];
      next[idx] = updated;
      return next;
    });
  }, []);

  const runMutation = useCallback(
    async (
      fn: () => Promise<PublishingRequestDocumentV1>,
      requestIdForAudit?: string,
    ): Promise<PublishingRequestDocumentV1> => {
      setSaving(true);
      setError('');
      try {
        const updated = await fn();
        upsertItem(updated);
        void loadAudit(requestIdForAudit ?? updated.id);
        return updated;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to save changes.';
        setError(msg);
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [loadAudit, upsertItem],
  );

  const createRequest = useCallback(
    async (input: CreatePublishingRequestInputV1) => {
      setSaving(true);
      setError('');
      try {
        const res = await adapter.create(null, input, {
          idempotencyKey: generateIdempotencyKey(),
        });
        upsertItem(res.request);
        void loadAudit(res.request.id);
        return res.request;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to create publishing request.';
        setError(msg);
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [adapter, loadAudit, upsertItem],
  );

  const updateDetails = useCallback(
    (requestId: string, input: UpdatePublishingRequestDetailsInputV1) =>
      runMutation(() => adapter.updateDetails(null, requestId, input), requestId),
    [adapter, runMutation],
  );

  const updateReview = useCallback(
    (requestId: string, input: UpdatePublishingRequestReviewInputV1) =>
      runMutation(() => adapter.updateReview(null, requestId, input), requestId),
    [adapter, runMutation],
  );

  const addConsultation = useCallback(
    (requestId: string, input: AddConsultationInputV1) =>
      runMutation(() => adapter.addConsultation(null, requestId, input), requestId),
    [adapter, runMutation],
  );

  const addMessage = useCallback(
    (requestId: string, input: AddNegotiationMessageInputV1) =>
      runMutation(() => adapter.addMessage(null, requestId, input), requestId),
    [adapter, runMutation],
  );

  const customizeAgreement = useCallback(
    (requestId: string, input: CustomizeAgreementInputV1) =>
      runMutation(() => adapter.customizeAgreement(null, requestId, input), requestId),
    [adapter, runMutation],
  );

  const studioRequest=useCallback(<T,>(path:string,init:RequestInit)=>fetchConnectedJson<T>(normalizedBaseUrl,async()=>tokenRef.current?tokenRef.current():null,'Agreement Studio',path,init),[normalizedBaseUrl]);
  const prepareStudioAuthor=useCallback((id:string,expectedRevision:number,options?:{syncNameToExistingProfile?:boolean})=>runMutation(async()=> (await studioRequest<{request:PublishingRequestDocumentV1}>('/api/v1/crm/agreement-authors/'+encodeURIComponent(id),{method:'POST',body:JSON.stringify({expectedRevision,...(options?.syncNameToExistingProfile?{syncNameToExistingProfile:true}:{})})})).request,id),[studioRequest,runMutation]);
  const returnToAuthor=useCallback((id:string,input:{expectedRevision:number;note:string;actorName?:string})=>runMutation(async()=> (await studioRequest<{request:PublishingRequestDocumentV1}>('/api/v1/publishing-requests/'+encodeURIComponent(id)+'/return-to-author',{method:'POST',body:JSON.stringify(input)})).request,id),[studioRequest,runMutation]);
  const listStudioPlans=useCallback(()=>studioRequest<{plans:StudioPlan[]}>('/api/v1/agreement-plans',{method:'GET'}),[studioRequest]);
  const switchStudioPlan=useCallback((id:string,input:{planId:string;planVersion:string;expectedRevision:number;expectedDraftVersion:number;confirmReset:boolean;reason:string})=>runMutation(async()=> (await studioRequest<{request:PublishingRequestDocumentV1}>('/api/v1/publishing-requests/'+encodeURIComponent(id)+'/agreement-plan',{method:'POST',body:JSON.stringify(input)})).request,id),[studioRequest,runMutation]);
  const saveStudioDraft=useCallback(async(id:string,input:{text:string;expectedRevision:number;expectedDraftVersion:number})=>{
    const result=await studioRequest<{request:PublishingRequestDocumentV1}>('/api/v1/publishing-requests/'+encodeURIComponent(id)+'/legal-draft',{method:'PATCH',body:JSON.stringify(input)});
    setItems(prev=>prev.map(row=>row.id===id&&row.revision===result.request.revision&&(row.legalDraft?.version??0)<=(result.request.legalDraft?.version??0)?{...row,legalDraft:result.request.legalDraft}:row));
    return result.request;
  },[studioRequest]);

  const resolveStudioClauses=useCallback((id:string,input:{expectedRevision:number;expectedDraftVersion:number;approvedRevision:number;approvedCanonicalSha256:string;decisions:import('../../backend/contracts').ClauseDecision[]})=>runMutation(async()=> (await studioRequest<{request:PublishingRequestDocumentV1}>('/api/v1/publishing-requests/'+encodeURIComponent(id)+'/clause-decisions',{method:'POST',body:JSON.stringify(input)})).request,id),[studioRequest,runMutation]);
  const addCustomizationComment=useCallback((id:string,input:{expectedRevision:number;thread:'plan'|'agreement';body:string;kind?:'comment'|'reply'|'consultation_summary'|'mutually_agreed_note';channel?:string;actorName?:string})=>runMutation(async()=> (await studioRequest<{request:PublishingRequestDocumentV1}>('/api/v1/publishing-requests/'+encodeURIComponent(id)+'/customization-comments',{method:'POST',body:JSON.stringify(input)})).request,id),[studioRequest,runMutation]);
  const approveAgreement = useCallback(
    (requestId: string, input: ApproveAgreementInputV1) =>
      runMutation(() => adapter.approveAgreement(null, requestId, input), requestId),
    [adapter, runMutation],
  );

  const openRevision = useCallback(
    (requestId: string, input: OpenAgreementRevisionInputV1) =>
      runMutation(() => adapter.openRevision(null, requestId, input), requestId),
    [adapter, runMutation],
  );

  const cancelOrReject = useCallback(
    (requestId: string, input: CancelOrRejectRequestInputV1) =>
      runMutation(() => adapter.cancelOrReject(null, requestId, input), requestId),
    [adapter, runMutation],
  );

  return {
    configured,
    unavailable,
    items,
    nextCursor,
    stageFilter,
    setStageFilter,
    search,
    setSearch,
    loading,
    loadingMore,
    saving,
    error,
    setError,
    auditByRequestId,
    refresh: () => void fetchList(),
    loadMore: () => (nextCursor ? void fetchList({ cursor: nextCursor, append: true }) : undefined),
    loadAudit,
    createRequest,
    updateDetails,
    updateReview,
    addConsultation,
    addMessage,
    customizeAgreement,
    listStudioPlans,
    prepareStudioAuthor,
    returnToAuthor,
    switchStudioPlan,
    saveStudioDraft,
    resolveStudioClauses,
    addCustomizationComment,
    approveAgreement,
    openRevision,
    cancelOrReject,
    // Fail-closed external integration readiness flags (Main 30 signature verifier & Zoho Payments)
    signatureVerifierConfigured: false,
    paymentProviderConfigured: false,
  };
}
