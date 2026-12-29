import type { AppRuntimeMode } from '../domain/appMode.ts';
import type {
  AcceptAuthorInvitationInputV1,
  AcceptAuthorInvitationResultV1,
  ActivateAuthorWorkspaceInputV1,
  AddConsultationInputV1,
  AddCrmLeadConsultationInputV1,
  AddNegotiationMessageInputV1,
  ApproveAgreementInputV1,
  AuthorAccountOverviewV1,
  AuthorEntitlementDocumentV1,
  AuthorPortalWorkspacePayloadV1,
  AuthorWorkspaceLifecycleReasonInputV1,
  BackendAuditEventDocumentV1,
  BackendEnvironmentConfig,
  CancelOrRejectRequestInputV1,
  CanonicalAuthorIdentityMappingV1,
  ConvertLeadToAuthorInputV1,
  ConvertLeadToAuthorResultV1,
  CreateCrmLeadInputV1,
  CreateOfflineAuthorRegistrationInputV1,
  CreatePublishingRequestInputV1,
  CrmAuthorListQueryV1,
  CrmAuthorListResponseV1,
  CrmAuthorProfileDocumentV1,
  CrmLeadDocumentV1,
  CrmLeadListQueryV1,
  CrmLeadListResponseV1,
  CustomizeAgreementInputV1,
  IssueAuthorInvitationInputV1,
  IssueAuthorInvitationResultV1,
  LinkLeadPublishingRequestInputV1,
  LinkVerifiedCustomerAccountInputV1,
  OfflineAuthorRegistrationDocumentV1,
  OfflineAuthorRegistrationResultV1,
  OpenAgreementRevisionInputV1,
  ProceedToPaymentInputV1,
  PublishingRequestDocumentV1,
  PublishingRequestListQueryV1,
  PublishingRequestListResponseV1,
  UpdateCrmLeadInputV1,
  UpdatePublishingRequestDetailsInputV1,
  UpdatePublishingRequestReviewInputV1,
  VerifyAgreementExecutionInputV1,
} from './contracts.ts';
import type { VerifiedActorContext } from './authorization.ts';

export type RepositoryAdapterKind = 'preview' | 'emulator_test' | 'connected_backend';

export type RepositoryErrorCode =
  | 'BACKEND_UNAVAILABLE'
  | 'PLAN_CATALOG_UNAVAILABLE'
  | 'SIGNATURE_VERIFIER_UNAVAILABLE'
  | 'PAYMENT_PROVIDER_NOT_CONFIGURED'
  | 'IDENTITY_VERIFIER_UNAVAILABLE'
  | 'UNVERIFIED_IDENTITY'
  | 'DUPLICATE_LEAD'
  | 'DUPLICATE_AUTHOR_PROFILE'
  | 'PROJECT_LINK_UNAUTHORIZED'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'REVISION_CONFLICT'
  | 'DUPLICATE_ACTIVE_REQUEST'
  | 'IDEMPOTENCY_CONFLICT';

export class RepositoryAdapterError extends Error {
  readonly code: RepositoryErrorCode;
  readonly status: number;

  constructor(code: RepositoryErrorCode, message: string, status = 500) {
    super(message);
    this.name = 'RepositoryAdapterError';
    this.code = code;
    this.status = status;
  }
}

export interface PublishingRequestRepositoryAdapter {
  readonly kind: RepositoryAdapterKind;
  readonly isAuthoritative: boolean;
  create(
    actor: VerifiedActorContext | null,
    input: CreatePublishingRequestInputV1,
    options: { idempotencyKey: string },
  ): Promise<{ created: boolean; request: PublishingRequestDocumentV1 }>;
  getById(
    actor: VerifiedActorContext | null,
    requestId: string,
  ): Promise<PublishingRequestDocumentV1>;
  list(
    actor: VerifiedActorContext | null,
    query?: PublishingRequestListQueryV1,
  ): Promise<PublishingRequestListResponseV1>;
  updateDetails(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: UpdatePublishingRequestDetailsInputV1,
  ): Promise<PublishingRequestDocumentV1>;
  updateReview(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: UpdatePublishingRequestReviewInputV1,
  ): Promise<PublishingRequestDocumentV1>;
  addConsultation(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: AddConsultationInputV1,
  ): Promise<PublishingRequestDocumentV1>;
  addMessage(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: AddNegotiationMessageInputV1,
  ): Promise<PublishingRequestDocumentV1>;
  customizeAgreement(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: CustomizeAgreementInputV1,
  ): Promise<PublishingRequestDocumentV1>;
  approveAgreement(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: ApproveAgreementInputV1,
  ): Promise<PublishingRequestDocumentV1>;
  openRevision(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: OpenAgreementRevisionInputV1,
  ): Promise<PublishingRequestDocumentV1>;
  verifyExecution(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: VerifyAgreementExecutionInputV1,
  ): Promise<PublishingRequestDocumentV1>;
  proceedToPayment(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: ProceedToPaymentInputV1,
  ): Promise<PublishingRequestDocumentV1>;
  cancelOrReject(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: CancelOrRejectRequestInputV1,
  ): Promise<PublishingRequestDocumentV1>;
  listAuditEvents(
    actor: VerifiedActorContext | null,
    requestId: string,
  ): Promise<BackendAuditEventDocumentV1[]>;
}

function mapHttpErrorCode(status: number, serverCode?: string): RepositoryErrorCode {
  if (serverCode === 'PLAN_CATALOG_UNAVAILABLE') return 'PLAN_CATALOG_UNAVAILABLE';
  if (serverCode === 'SIGNATURE_VERIFIER_UNAVAILABLE') return 'SIGNATURE_VERIFIER_UNAVAILABLE';
  if (serverCode === 'PAYMENT_PROVIDER_NOT_CONFIGURED') return 'PAYMENT_PROVIDER_NOT_CONFIGURED';
  if (serverCode === 'IDENTITY_VERIFIER_UNAVAILABLE') return 'IDENTITY_VERIFIER_UNAVAILABLE';
  if (serverCode === 'UNVERIFIED_IDENTITY') return 'UNVERIFIED_IDENTITY';
  if (serverCode === 'DUPLICATE_LEAD') return 'DUPLICATE_LEAD';
  if (serverCode === 'DUPLICATE_AUTHOR_PROFILE') return 'DUPLICATE_AUTHOR_PROFILE';
  if (serverCode === 'PROJECT_LINK_UNAUTHORIZED') return 'PROJECT_LINK_UNAUTHORIZED';
  if (serverCode === 'DUPLICATE_ACTIVE_REQUEST') return 'DUPLICATE_ACTIVE_REQUEST';
  if (serverCode === 'IDEMPOTENCY_PAYLOAD_MISMATCH') return 'IDEMPOTENCY_CONFLICT';
  if (status === 401) return 'UNAUTHENTICATED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409) return 'REVISION_CONFLICT';
  if (status === 400) return 'VALIDATION_ERROR';
  return 'BACKEND_UNAVAILABLE';
}

/**
 * Connected backend adapter — strictly fail-closed when the connected API endpoint
 * is not deployed or unreachable. NEVER falls back to synthetic data or localStorage.
 */
export class ConnectedPublishingRequestAdapter implements PublishingRequestRepositoryAdapter {
  readonly kind = 'connected_backend' as const;
  readonly isAuthoritative = true;
  private readonly apiBaseUrl: string | null;
  private readonly getBearerToken: () => Promise<string | null>;

  constructor(options: {
    apiBaseUrl: string | null;
    getBearerToken?: () => Promise<string | null>;
  }) {
    this.apiBaseUrl = options.apiBaseUrl?.trim().replace(/\/+$/, '') || null;
    this.getBearerToken = options.getBearerToken ?? (async () => null);
  }

  get isConfigured(): boolean {
    return Boolean(this.apiBaseUrl);
  }

  private assertConfigured(): string {
    if (!this.apiBaseUrl) {
      throw new RepositoryAdapterError(
        'BACKEND_UNAVAILABLE',
        'Publishing request backend service is not connected yet. Connected mode fails closed without synthetic fallback.',
        503,
      );
    }
    return this.apiBaseUrl;
  }

  private async requestJson<T>(path: string, init: RequestInit): Promise<T> {
    const base = this.assertConfigured();
    const token = await this.getBearerToken();
    if (!token) {
      throw new RepositoryAdapterError('UNAUTHENTICATED', 'Authentication token is required.', 401);
    }

    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        ...init,
        redirect: 'error',
        cache: 'no-store',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
          ...(init.headers ?? {}),
        },
      });
    } catch {
      throw new RepositoryAdapterError(
        'BACKEND_UNAVAILABLE',
        'Unable to reach the publishing request service.',
        503,
      );
    }

    const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    if (!res.ok) {
      throw new RepositoryAdapterError(
        mapHttpErrorCode(res.status, data.code),
        data.error || `Backend request failed (${res.status}).`,
        res.status,
      );
    }
    return data as T;
  }

  async create(
    _actor: VerifiedActorContext | null,
    input: CreatePublishingRequestInputV1,
    options: { idempotencyKey: string },
  ): Promise<{ created: boolean; request: PublishingRequestDocumentV1 }> {
    return this.requestJson('/api/v1/publishing-requests', {
      method: 'POST',
      headers: { 'idempotency-key': options.idempotencyKey },
      body: JSON.stringify(input),
    });
  }

  async getById(
    _actor: VerifiedActorContext | null,
    requestId: string,
  ): Promise<PublishingRequestDocumentV1> {
    const res = await this.requestJson<{ request: PublishingRequestDocumentV1 }>(
      `/api/v1/publishing-requests/${encodeURIComponent(requestId)}`,
      { method: 'GET' },
    );
    return res.request;
  }

  async list(
    _actor: VerifiedActorContext | null,
    query: PublishingRequestListQueryV1 = {},
  ): Promise<PublishingRequestListResponseV1> {
    const params = new URLSearchParams();
    if (query.limit) params.set('limit', String(query.limit));
    if (query.cursor) params.set('cursor', query.cursor);
    if (query.stage) params.set('stage', query.stage);
    if (query.coordinatorName) params.set('coordinatorName', query.coordinatorName);
    if (query.authorId) params.set('authorId', query.authorId);
    if (query.search) params.set('search', query.search);
    const qs = params.toString();
    return this.requestJson(`/api/v1/publishing-requests${qs ? `?${qs}` : ''}`, {
      method: 'GET',
    });
  }

  async updateDetails(
    _actor: VerifiedActorContext | null,
    requestId: string,
    input: UpdatePublishingRequestDetailsInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const res = await this.requestJson<{ request: PublishingRequestDocumentV1 }>(
      `/api/v1/publishing-requests/${encodeURIComponent(requestId)}`,
      { method: 'PATCH', body: JSON.stringify(input) },
    );
    return res.request;
  }

  async updateReview(
    _actor: VerifiedActorContext | null,
    requestId: string,
    input: UpdatePublishingRequestReviewInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const res = await this.requestJson<{ request: PublishingRequestDocumentV1 }>(
      `/api/v1/publishing-requests/${encodeURIComponent(requestId)}/review`,
      { method: 'PATCH', body: JSON.stringify(input) },
    );
    return res.request;
  }

  async addConsultation(
    _actor: VerifiedActorContext | null,
    requestId: string,
    input: AddConsultationInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const res = await this.requestJson<{ request: PublishingRequestDocumentV1 }>(
      `/api/v1/publishing-requests/${encodeURIComponent(requestId)}/consultations`,
      { method: 'POST', body: JSON.stringify(input) },
    );
    return res.request;
  }

  async addMessage(
    _actor: VerifiedActorContext | null,
    requestId: string,
    input: AddNegotiationMessageInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const res = await this.requestJson<{ request: PublishingRequestDocumentV1 }>(
      `/api/v1/publishing-requests/${encodeURIComponent(requestId)}/messages`,
      { method: 'POST', body: JSON.stringify(input) },
    );
    return res.request;
  }

  async customizeAgreement(
    _actor: VerifiedActorContext | null,
    requestId: string,
    input: CustomizeAgreementInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const res = await this.requestJson<{ request: PublishingRequestDocumentV1 }>(
      `/api/v1/publishing-requests/${encodeURIComponent(requestId)}/agreement`,
      { method: 'PATCH', body: JSON.stringify(input) },
    );
    return res.request;
  }

  async approveAgreement(
    _actor: VerifiedActorContext | null,
    requestId: string,
    input: ApproveAgreementInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const res = await this.requestJson<{ request: PublishingRequestDocumentV1 }>(
      `/api/v1/publishing-requests/${encodeURIComponent(requestId)}/approve`,
      { method: 'POST', body: JSON.stringify(input) },
    );
    return res.request;
  }

  async openRevision(
    _actor: VerifiedActorContext | null,
    requestId: string,
    input: OpenAgreementRevisionInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const res = await this.requestJson<{ request: PublishingRequestDocumentV1 }>(
      `/api/v1/publishing-requests/${encodeURIComponent(requestId)}/revisions`,
      { method: 'POST', body: JSON.stringify(input) },
    );
    return res.request;
  }

  async verifyExecution(
    _actor: VerifiedActorContext | null,
    requestId: string,
    input: VerifyAgreementExecutionInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const res = await this.requestJson<{ request: PublishingRequestDocumentV1 }>(
      `/api/v1/publishing-requests/${encodeURIComponent(requestId)}/verify-execution`,
      { method: 'POST', body: JSON.stringify(input) },
    );
    return res.request;
  }

  async proceedToPayment(
    _actor: VerifiedActorContext | null,
    requestId: string,
    input: ProceedToPaymentInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const res = await this.requestJson<{ request: PublishingRequestDocumentV1 }>(
      `/api/v1/publishing-requests/${encodeURIComponent(requestId)}/proceed-payment`,
      { method: 'POST', body: JSON.stringify(input) },
    );
    return res.request;
  }

  async cancelOrReject(
    _actor: VerifiedActorContext | null,
    requestId: string,
    input: CancelOrRejectRequestInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const endpoint = input.action === 'cancel' ? 'cancel' : 'reject';
    const res = await this.requestJson<{ request: PublishingRequestDocumentV1 }>(
      `/api/v1/publishing-requests/${encodeURIComponent(requestId)}/${endpoint}`,
      { method: 'POST', body: JSON.stringify(input) },
    );
    return res.request;
  }

  async listAuditEvents(
    _actor: VerifiedActorContext | null,
    requestId: string,
  ): Promise<BackendAuditEventDocumentV1[]> {
    const res = await this.requestJson<{ events: BackendAuditEventDocumentV1[] }>(
      `/api/v1/publishing-requests/${encodeURIComponent(requestId)}/audit`,
      { method: 'GET' },
    );
    return res.events;
  }
}

/**
 * Isolated Preview Adapter — operates strictly in memory for preview mode.
 * Never persists to localStorage and never executes in connected mode.
 */
export class PreviewPublishingRequestAdapter implements PublishingRequestRepositoryAdapter {
  readonly kind = 'preview' as const;
  readonly isAuthoritative = false;
  private readonly records = new Map<string, PublishingRequestDocumentV1>();
  private readonly audit = new Map<string, BackendAuditEventDocumentV1[]>();

  constructor(seed: PublishingRequestDocumentV1[] = []) {
    for (const item of seed) {
      this.records.set(item.id, structuredClone(item));
    }
  }

  async create(
    actor: VerifiedActorContext | null,
    input: CreatePublishingRequestInputV1,
    options: { idempotencyKey: string },
  ): Promise<{ created: boolean; request: PublishingRequestDocumentV1 }> {
    const now = new Date().toISOString();
    const id = `PREQ-${String(this.records.size + 1).padStart(3, '0')}`;
    const basePricePaise = input.planId === 'elite_v1' ? 3_450_000 : 1_850_000;
    const doc: PublishingRequestDocumentV1 = {
      schemaVersion: '1.0.0',
      id,
      source: input.source,
      stage: 'request_received',
      authorId: input.authorId ?? null,
      authorUid: input.authorUid ?? actor?.uid ?? null,
      authorName: input.authorName.trim(),
      authorEmail: input.authorEmail.trim().toLowerCase(),
      authorPhone: input.authorPhone?.trim() ?? '',
      bookTitle: input.bookTitle.trim(),
      manuscriptSummary: input.manuscriptSummary?.trim() ?? '',
      standardTermsRef: input.standardTermsRef?.trim() || 'Astralink Standard Publishing Agreement v3.0',
      customRequirements: input.customRequirements?.trim() ?? '',
      selectedPlanSnapshot: {
        planId: input.planId,
        planName: input.planId === 'elite_v1' ? 'Elite' : 'Infinity',
        basePricePaise,
        currency: 'INR',
        includedServices: [],
        deliverables: [],
        includedAuthorCopies: input.planId === 'elite_v1' ? 20 : 10,
        royaltyTerms: '100% net profit royalty',
        publishingTimeline: '45 days',
        capturedAt: now,
      },
      agreedTotalPaise: basePricePaise,
      currency: 'INR',
      requestedChanges: (input.requestedChanges ?? []).map((c, idx) => ({
        id: `CHG-${String(idx + 1).padStart(2, '0')}`,
        summary: c.summary.trim(),
        requestedBy: 'author',
        status: 'pending',
        decisionNote: '',
        at: now,
      })),
      consultations: [],
      messages: [],
      agreementRevisions: [],
      historicalExecutedSnapshots: [],
      coordinatorUid: null,
      coordinatorName: input.coordinatorName?.trim() || 'Meera Nair',
      followUpDate: null,
      authorVisibleResponse: '',
      internalNotes: '',
      revision: 1,
      approvedRevision: null,
      approvedAt: null,
      approvedByUid: null,
      approvedCanonicalSha256: null,
      agreementExecuted: false,
      agreementExecutedAt: null,
      executedAgreementRef: null,
      canonicalAgreementSha256: null,
      executionVerificationId: null,
      paymentReady: false,
      cancellationReason: null,
      rejectionReason: null,
      createdAt: now,
      createdByUid: actor?.uid ?? 'preview-admin',
      updatedAt: now,
      updatedByUid: actor?.uid ?? 'preview-admin',
    };
    this.records.set(id, doc);
    this.audit.set(id, [
      {
        schemaVersion: '1.0.0',
        id: `PAUD-${id}-1`,
        entityType: 'publishing_request',
        entityId: id,
        action: 'publishing_request.created_preview',
        actorUid: actor?.uid ?? 'preview-admin',
        actorRole: actor?.role ?? 'admin',
        actorEmail: actor?.email ?? null,
        requestId: id,
        idempotencyKey: options.idempotencyKey,
        occurredAt: now,
        metadata: { planId: input.planId, previewOnly: true },
      },
    ]);
    return { created: true, request: structuredClone(doc) };
  }

  async getById(
    _actor: VerifiedActorContext | null,
    requestId: string,
  ): Promise<PublishingRequestDocumentV1> {
    const found = this.records.get(requestId);
    if (!found) {
      throw new RepositoryAdapterError('NOT_FOUND', 'Publishing request not found.', 404);
    }
    return structuredClone(found);
  }

  async list(
    _actor: VerifiedActorContext | null,
    query: PublishingRequestListQueryV1 = {},
  ): Promise<PublishingRequestListResponseV1> {
    const limit = Math.min(Math.max(query.limit ?? 20, 1), 50);
    const q = query.search?.trim().toLowerCase() ?? '';
    const items = Array.from(this.records.values())
      .filter((r) => !query.stage || r.stage === query.stage)
      .filter(
        (r) =>
          !q ||
          r.bookTitle.toLowerCase().includes(q) ||
          r.authorName.toLowerCase().includes(q) ||
          r.id.toLowerCase().includes(q),
      )
      .slice(0, limit)
      .map((r) => structuredClone(r));
    return { items, nextCursor: null, limit };
  }

  async updateDetails(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: UpdatePublishingRequestDetailsInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const found = this.records.get(requestId);
    if (!found) throw new RepositoryAdapterError('NOT_FOUND', 'Publishing request not found.', 404);
    if (found.revision !== input.expectedRevision) {
      throw new RepositoryAdapterError('REVISION_CONFLICT', 'Revision conflict.', 409);
    }
    const updated: PublishingRequestDocumentV1 = {
      ...found,
      authorName: input.authorName ?? found.authorName,
      authorPhone: input.authorPhone ?? found.authorPhone,
      bookTitle: input.bookTitle ?? found.bookTitle,
      manuscriptSummary: input.manuscriptSummary ?? found.manuscriptSummary,
      customRequirements: input.customRequirements ?? found.customRequirements,
      revision: found.revision + 1,
      updatedAt: new Date().toISOString(),
      updatedByUid: actor?.uid ?? 'preview-admin',
    };
    this.records.set(requestId, updated);
    return structuredClone(updated);
  }

  async updateReview(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: UpdatePublishingRequestReviewInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const found = this.records.get(requestId);
    if (!found) {
      throw new RepositoryAdapterError('NOT_FOUND', 'Publishing request not found.', 404);
    }
    if (found.revision !== input.expectedRevision) {
      throw new RepositoryAdapterError('REVISION_CONFLICT', 'Revision conflict.', 409);
    }
    const updated: PublishingRequestDocumentV1 = {
      ...found,
      stage: input.stage ?? found.stage,
      coordinatorName: input.coordinatorName ?? found.coordinatorName,
      followUpDate: input.followUpDate !== undefined ? input.followUpDate : found.followUpDate,
      internalNotes: input.internalNotes !== undefined ? input.internalNotes : found.internalNotes,
      authorVisibleResponse:
        input.authorVisibleResponse !== undefined
          ? input.authorVisibleResponse
          : found.authorVisibleResponse,
      revision: found.revision + 1,
      updatedAt: new Date().toISOString(),
      updatedByUid: actor?.uid ?? 'preview-admin',
    };
    this.records.set(requestId, updated);
    return structuredClone(updated);
  }

  async addConsultation(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: AddConsultationInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const found = this.records.get(requestId);
    if (!found) throw new RepositoryAdapterError('NOT_FOUND', 'Publishing request not found.', 404);
    if (found.revision !== input.expectedRevision) {
      throw new RepositoryAdapterError('REVISION_CONFLICT', 'Revision conflict.', 409);
    }
    const now = new Date().toISOString();
    const updated: PublishingRequestDocumentV1 = {
      ...found,
      consultations: [
        {
          id: `CON-${(found.consultations?.length ?? 0) + 1}`,
          at: now,
          coordinator: input.coordinator || found.coordinatorName,
          coordinatorUid: actor?.uid ?? 'preview-admin',
          channel: input.channel,
          summary: input.summary,
          followUpDate: input.followUpDate ?? null,
        },
        ...(found.consultations ?? []),
      ],
      followUpDate: input.followUpDate ?? found.followUpDate,
      revision: found.revision + 1,
      updatedAt: now,
      updatedByUid: actor?.uid ?? 'preview-admin',
    };
    this.records.set(requestId, updated);
    return structuredClone(updated);
  }

  async addMessage(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: AddNegotiationMessageInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const found = this.records.get(requestId);
    if (!found) throw new RepositoryAdapterError('NOT_FOUND', 'Publishing request not found.', 404);
    if (found.revision !== input.expectedRevision) {
      throw new RepositoryAdapterError('REVISION_CONFLICT', 'Revision conflict.', 409);
    }
    const now = new Date().toISOString();
    const updated: PublishingRequestDocumentV1 = {
      ...found,
      messages: [
        ...(found.messages ?? []),
        {
          id: `MSG-${(found.messages?.length ?? 0) + 1}`,
          visibility: input.visibility,
          sender: input.sender || found.coordinatorName,
          senderUid: actor?.uid ?? 'preview-admin',
          body: input.body,
          at: now,
        },
      ],
      revision: found.revision + 1,
      updatedAt: now,
      updatedByUid: actor?.uid ?? 'preview-admin',
    };
    this.records.set(requestId, updated);
    return structuredClone(updated);
  }

  async customizeAgreement(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: CustomizeAgreementInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const found = this.records.get(requestId);
    if (!found) throw new RepositoryAdapterError('NOT_FOUND', 'Publishing request not found.', 404);
    if (found.revision !== input.expectedRevision) {
      throw new RepositoryAdapterError('REVISION_CONFLICT', 'Revision conflict.', 409);
    }
    const addOnsPaise = input.additionalServices.reduce((s, item) => s + item.pricePaise, 0);
    const agreedTotalPaise =
      found.selectedPlanSnapshot.basePricePaise + addOnsPaise - input.negotiatedDiscountPaise;
    const now = new Date().toISOString();
    const updated: PublishingRequestDocumentV1 = {
      ...found,
      stage: 'revised_agreement',
      agreedTotalPaise,
      revision: found.revision + 1,
      updatedAt: now,
      updatedByUid: actor?.uid ?? 'preview-admin',
    };
    this.records.set(requestId, updated);
    return structuredClone(updated);
  }

  async approveAgreement(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: ApproveAgreementInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const found = this.records.get(requestId);
    if (!found) throw new RepositoryAdapterError('NOT_FOUND', 'Publishing request not found.', 404);
    if (found.revision !== input.expectedRevision) {
      throw new RepositoryAdapterError('REVISION_CONFLICT', 'Revision conflict.', 409);
    }
    const now = new Date().toISOString();
    const updated: PublishingRequestDocumentV1 = {
      ...found,
      stage: input.sendForSignature ? 'awaiting_signature' : 'approved',
      approvedRevision: found.revision + 1,
      approvedAt: now,
      approvedByUid: actor?.uid ?? 'preview-admin',
      revision: found.revision + 1,
      updatedAt: now,
      updatedByUid: actor?.uid ?? 'preview-admin',
    };
    this.records.set(requestId, updated);
    return structuredClone(updated);
  }

  async openRevision(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: OpenAgreementRevisionInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const found = this.records.get(requestId);
    if (!found) throw new RepositoryAdapterError('NOT_FOUND', 'Publishing request not found.', 404);
    if (found.revision !== input.expectedRevision) {
      throw new RepositoryAdapterError('REVISION_CONFLICT', 'Revision conflict.', 409);
    }
    const now = new Date().toISOString();
    const updated: PublishingRequestDocumentV1 = {
      ...found,
      stage: 'revised_agreement',
      agreementExecuted: false,
      paymentReady: false,
      revision: found.revision + 1,
      updatedAt: now,
      updatedByUid: actor?.uid ?? 'preview-admin',
    };
    this.records.set(requestId, updated);
    return structuredClone(updated);
  }

  async verifyExecution(): Promise<PublishingRequestDocumentV1> {
    throw new RepositoryAdapterError(
      'SIGNATURE_VERIFIER_UNAVAILABLE',
      'Canonical signature verification is not available in preview mode.',
      503,
    );
  }

  async proceedToPayment(): Promise<PublishingRequestDocumentV1> {
    throw new RepositoryAdapterError(
      'PAYMENT_PROVIDER_NOT_CONFIGURED',
      'Payment provider is not available in preview mode.',
      503,
    );
  }

  async cancelOrReject(
    actor: VerifiedActorContext | null,
    requestId: string,
    input: CancelOrRejectRequestInputV1,
  ): Promise<PublishingRequestDocumentV1> {
    const found = this.records.get(requestId);
    if (!found) throw new RepositoryAdapterError('NOT_FOUND', 'Publishing request not found.', 404);
    if (found.revision !== input.expectedRevision) {
      throw new RepositoryAdapterError('REVISION_CONFLICT', 'Revision conflict.', 409);
    }
    const now = new Date().toISOString();
    const updated: PublishingRequestDocumentV1 = {
      ...found,
      stage: input.action === 'cancel' ? 'cancelled' : 'rejected',
      cancellationReason: input.action === 'cancel' ? input.reason : found.cancellationReason,
      rejectionReason: input.action === 'reject' ? input.reason : found.rejectionReason,
      revision: found.revision + 1,
      updatedAt: now,
      updatedByUid: actor?.uid ?? 'preview-admin',
    };
    this.records.set(requestId, updated);
    return structuredClone(updated);
  }

  async listAuditEvents(
    _actor: VerifiedActorContext | null,
    requestId: string,
  ): Promise<BackendAuditEventDocumentV1[]> {
    return structuredClone(this.audit.get(requestId) ?? []);
  }
}

/**
 * Central repository adapter selector.
 * Ensures connected mode NEVER receives the Preview adapter or synthetic fallback.
 */
export function selectPublishingRequestAdapter(options: {
  runtimeMode: AppRuntimeMode;
  envConfig?: BackendEnvironmentConfig;
  emulatorAdapter?: PublishingRequestRepositoryAdapter;
  previewSeed?: PublishingRequestDocumentV1[];
  getBearerToken?: () => Promise<string | null>;
}): PublishingRequestRepositoryAdapter {
  if (options.runtimeMode === 'preview') {
    if (options.envConfig && !options.envConfig.allowSyntheticPreview) {
      throw new RepositoryAdapterError(
        'FORBIDDEN',
        `Synthetic preview adapter is forbidden in "${options.envConfig.environment}" environment.`,
        403,
      );
    }
    return new PreviewPublishingRequestAdapter(options.previewSeed);
  }

  if (options.envConfig?.environment === 'firebase_emulator' && options.emulatorAdapter) {
    if (options.emulatorAdapter.kind !== 'emulator_test') {
      throw new RepositoryAdapterError('FORBIDDEN', 'An isolated emulator adapter is required.', 403);
    }
    return options.emulatorAdapter;
  }
  return new ConnectedPublishingRequestAdapter({
    apiBaseUrl: options.envConfig?.apiBaseUrl ?? null,
    getBearerToken: options.getBearerToken,
  });
}

/* ============================================================================
 * Fast Track 1B — Connected CRM & Offline Author Registration Adapters
 * ========================================================================== */

export interface CrmRepositoryAdapter {
  readonly kind: RepositoryAdapterKind;
  readonly isAuthoritative: boolean;
  readonly isConfigured: boolean;
  createLead(
    input: CreateCrmLeadInputV1,
    options: { idempotencyKey: string },
  ): Promise<{ created: boolean; lead: CrmLeadDocumentV1 }>;
  getLead(leadId: string): Promise<CrmLeadDocumentV1>;
  listLeads(query?: CrmLeadListQueryV1): Promise<CrmLeadListResponseV1>;
  updateLead(leadId: string, input: UpdateCrmLeadInputV1): Promise<CrmLeadDocumentV1>;
  addConsultation(
    leadId: string,
    input: AddCrmLeadConsultationInputV1,
  ): Promise<CrmLeadDocumentV1>;
  linkPublishingRequest(
    leadId: string,
    input: LinkLeadPublishingRequestInputV1,
  ): Promise<CrmLeadDocumentV1>;
  convertLeadToAuthor(
    leadId: string,
    input: ConvertLeadToAuthorInputV1,
    options: { idempotencyKey: string },
  ): Promise<ConvertLeadToAuthorResultV1>;
  listAuthors(query?: CrmAuthorListQueryV1): Promise<CrmAuthorListResponseV1>;
  getAuthor(authorId: string): Promise<CrmAuthorProfileDocumentV1>;
  getIdentityMapping(authorId: string): Promise<CanonicalAuthorIdentityMappingV1>;
  listAuditEvents(entityId: string): Promise<BackendAuditEventDocumentV1[]>;
}

export interface AuthorRegistrationRepositoryAdapter {
  readonly kind: RepositoryAdapterKind;
  readonly isAuthoritative: boolean;
  readonly isConfigured: boolean;
  registerOfflineAuthor(
    input: CreateOfflineAuthorRegistrationInputV1,
    options: { idempotencyKey: string },
  ): Promise<OfflineAuthorRegistrationResultV1>;
  listRegistrations(query?: {
    limit?: number;
    cursor?: string | null;
  }): Promise<{
    items: OfflineAuthorRegistrationDocumentV1[];
    nextCursor: string | null;
    limit: number;
  }>;
  getRegistration(registrationId: string): Promise<OfflineAuthorRegistrationDocumentV1>;
}

export async function fetchConnectedJson<T>(
  apiBaseUrl: string | null,
  getBearerToken: () => Promise<string | null>,
  serviceLabel: string,
  path: string,
  init: RequestInit,
): Promise<T> {
  if (!apiBaseUrl) {
    throw new RepositoryAdapterError(
      'BACKEND_UNAVAILABLE',
      `${serviceLabel} backend service is not connected yet. Connected mode fails closed without synthetic fallback.`,
      503,
    );
  }
  const token = await getBearerToken();
  if (!token) {
    throw new RepositoryAdapterError('UNAUTHENTICATED', 'Authentication token is required.', 401);
  }

  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl}${path}`, {
      ...init,
      redirect: 'error',
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new RepositoryAdapterError(
      'BACKEND_UNAVAILABLE',
      `Unable to reach the ${serviceLabel.toLowerCase()} service.`,
      503,
    );
  }

  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) {
    throw new RepositoryAdapterError(
      mapHttpErrorCode(res.status, data.code),
      data.error || `Backend request failed (${res.status}).`,
      res.status,
    );
  }
  return data as T;
}

/**
 * Connected CRM backend adapter — strictly fail-closed when API endpoint is unconfigured.
 */
export class ConnectedCrmAdapter implements CrmRepositoryAdapter {
  readonly kind = 'connected_backend' as const;
  readonly isAuthoritative = true;
  private readonly apiBaseUrl: string | null;
  private readonly getBearerToken: () => Promise<string | null>;

  constructor(options: {
    apiBaseUrl: string | null;
    getBearerToken?: () => Promise<string | null>;
  }) {
    this.apiBaseUrl = options.apiBaseUrl?.trim().replace(/\/+$/, '') || null;
    this.getBearerToken = options.getBearerToken ?? (async () => null);
  }

  get isConfigured(): boolean {
    return Boolean(this.apiBaseUrl);
  }

  private request<T>(path: string, init: RequestInit): Promise<T> {
    return fetchConnectedJson<T>(this.apiBaseUrl, this.getBearerToken, 'CRM', path, init);
  }

  createLead(
    input: CreateCrmLeadInputV1,
    options: { idempotencyKey: string },
  ): Promise<{ created: boolean; lead: CrmLeadDocumentV1 }> {
    return this.request('/api/v1/crm/leads', {
      method: 'POST',
      headers: { 'idempotency-key': options.idempotencyKey },
      body: JSON.stringify(input),
    });
  }

  async getLead(leadId: string): Promise<CrmLeadDocumentV1> {
    const res = await this.request<{ lead: CrmLeadDocumentV1 }>(
      `/api/v1/crm/leads/${encodeURIComponent(leadId)}`,
      { method: 'GET' },
    );
    return res.lead;
  }

  listLeads(query: CrmLeadListQueryV1 = {}): Promise<CrmLeadListResponseV1> {
    const params = new URLSearchParams();
    if (query.limit) params.set('limit', String(query.limit));
    if (query.cursor) params.set('cursor', query.cursor);
    if (query.stage) params.set('stage', query.stage);
    if (query.assignedCoordinatorName) {
      params.set('assignedCoordinatorName', query.assignedCoordinatorName);
    }
    if (query.followUpDue) params.set('followUpDue', 'true');
    if (query.search) params.set('search', query.search);
    const qs = params.toString();
    return this.request(`/api/v1/crm/leads${qs ? `?${qs}` : ''}`, { method: 'GET' });
  }

  async updateLead(leadId: string, input: UpdateCrmLeadInputV1): Promise<CrmLeadDocumentV1> {
    const res = await this.request<{ lead: CrmLeadDocumentV1 }>(
      `/api/v1/crm/leads/${encodeURIComponent(leadId)}`,
      { method: 'PATCH', body: JSON.stringify(input) },
    );
    return res.lead;
  }

  async addConsultation(
    leadId: string,
    input: AddCrmLeadConsultationInputV1,
  ): Promise<CrmLeadDocumentV1> {
    const res = await this.request<{ lead: CrmLeadDocumentV1 }>(
      `/api/v1/crm/leads/${encodeURIComponent(leadId)}/consultations`,
      { method: 'POST', body: JSON.stringify(input) },
    );
    return res.lead;
  }

  async linkPublishingRequest(
    leadId: string,
    input: LinkLeadPublishingRequestInputV1,
  ): Promise<CrmLeadDocumentV1> {
    const res = await this.request<{ lead: CrmLeadDocumentV1 }>(
      `/api/v1/crm/leads/${encodeURIComponent(leadId)}/link-request`,
      { method: 'POST', body: JSON.stringify(input) },
    );
    return res.lead;
  }

  convertLeadToAuthor(
    leadId: string,
    input: ConvertLeadToAuthorInputV1,
    options: { idempotencyKey: string },
  ): Promise<ConvertLeadToAuthorResultV1> {
    return this.request(`/api/v1/crm/leads/${encodeURIComponent(leadId)}/convert`, {
      method: 'POST',
      headers: { 'idempotency-key': options.idempotencyKey },
      body: JSON.stringify(input),
    });
  }

  listAuthors(query: CrmAuthorListQueryV1 = {}): Promise<CrmAuthorListResponseV1> {
    const params = new URLSearchParams();
    if (query.limit) params.set('limit', String(query.limit));
    if (query.cursor) params.set('cursor', query.cursor);
    if (query.search) params.set('search', query.search);
    const qs = params.toString();
    return this.request(`/api/v1/crm/authors${qs ? `?${qs}` : ''}`, { method: 'GET' });
  }

  async getAuthor(authorId: string): Promise<CrmAuthorProfileDocumentV1> {
    const res = await this.request<{ author: CrmAuthorProfileDocumentV1 }>(
      `/api/v1/crm/authors/${encodeURIComponent(authorId)}`,
      { method: 'GET' },
    );
    return res.author;
  }

  async getIdentityMapping(authorId: string): Promise<CanonicalAuthorIdentityMappingV1> {
    const res = await this.request<{ identityMapping: CanonicalAuthorIdentityMappingV1 }>(
      `/api/v1/author-identities/${encodeURIComponent(authorId)}`,
      { method: 'GET' },
    );
    return res.identityMapping;
  }

  async listAuditEvents(entityId: string): Promise<BackendAuditEventDocumentV1[]> {
    const res = await this.request<{ events: BackendAuditEventDocumentV1[] }>(
      `/api/v1/crm/audit/${encodeURIComponent(entityId)}`,
      { method: 'GET' },
    );
    return res.events;
  }
}

/**
 * Connected Offline Author Registration backend adapter — strictly fail-closed when unconfigured.
 */
export class ConnectedAuthorRegistrationAdapter implements AuthorRegistrationRepositoryAdapter {
  readonly kind = 'connected_backend' as const;
  readonly isAuthoritative = true;
  private readonly apiBaseUrl: string | null;
  private readonly getBearerToken: () => Promise<string | null>;

  constructor(options: {
    apiBaseUrl: string | null;
    getBearerToken?: () => Promise<string | null>;
  }) {
    this.apiBaseUrl = options.apiBaseUrl?.trim().replace(/\/+$/, '') || null;
    this.getBearerToken = options.getBearerToken ?? (async () => null);
  }

  get isConfigured(): boolean {
    return Boolean(this.apiBaseUrl);
  }

  private request<T>(path: string, init: RequestInit): Promise<T> {
    return fetchConnectedJson<T>(
      this.apiBaseUrl,
      this.getBearerToken,
      'Offline author registration',
      path,
      init,
    );
  }

  registerOfflineAuthor(
    input: CreateOfflineAuthorRegistrationInputV1,
    options: { idempotencyKey: string },
  ): Promise<OfflineAuthorRegistrationResultV1> {
    return this.request('/api/v1/author-registrations', {
      method: 'POST',
      headers: { 'idempotency-key': options.idempotencyKey },
      body: JSON.stringify(input),
    });
  }

  listRegistrations(query: { limit?: number; cursor?: string | null } = {}): Promise<{
    items: OfflineAuthorRegistrationDocumentV1[];
    nextCursor: string | null;
    limit: number;
  }> {
    const params = new URLSearchParams();
    if (query.limit) params.set('limit', String(query.limit));
    if (query.cursor) params.set('cursor', query.cursor);
    const qs = params.toString();
    return this.request(`/api/v1/author-registrations${qs ? `?${qs}` : ''}`, {
      method: 'GET',
    });
  }

  async getRegistration(registrationId: string): Promise<OfflineAuthorRegistrationDocumentV1> {
    const res = await this.request<{ registration: OfflineAuthorRegistrationDocumentV1 }>(
      `/api/v1/author-registrations/${encodeURIComponent(registrationId)}`,
      { method: 'GET' },
    );
    return res.registration;
  }
}

/* ============================================================================
 * Fast Track 1C — Connected Central Identity, Activation & UID Portal Adapters
 * ========================================================================== */

export interface AuthorIdentityRepositoryAdapter {
  readonly kind: RepositoryAdapterKind;
  readonly isAuthoritative: boolean;
  readonly isConfigured: boolean;
  getAuthorAccountOverview(authorId: string): Promise<AuthorAccountOverviewV1>;
  listAuditEvents(authorId: string): Promise<BackendAuditEventDocumentV1[]>;
  issueInvitation(
    authorId: string,
    input: IssueAuthorInvitationInputV1,
    options: { idempotencyKey: string },
  ): Promise<IssueAuthorInvitationResultV1>;
  revokeInvitation(invitationId: string, reason: string): Promise<{ invitation: Record<string, unknown> }>;
  acceptInvitation(
    input: AcceptAuthorInvitationInputV1,
    options: { idempotencyKey: string },
  ): Promise<AcceptAuthorInvitationResultV1>;
  linkVerifiedCustomer(
    authorId: string,
    input: LinkVerifiedCustomerAccountInputV1,
    options: { idempotencyKey: string },
  ): Promise<{
    authorId: string;
    customerAccountId: string;
    bookstoreCustomerEligible: boolean;
    account: AuthorEntitlementDocumentV1 | null;
    identityMapping: CanonicalAuthorIdentityMappingV1;
  }>;
  activateWorkspace(
    authorId: string,
    input: ActivateAuthorWorkspaceInputV1,
    options: { idempotencyKey: string },
  ): Promise<{
    activated: boolean;
    account: AuthorEntitlementDocumentV1;
    identityMapping: CanonicalAuthorIdentityMappingV1;
  }>;
  suspendWorkspace(
    authorId: string,
    input: AuthorWorkspaceLifecycleReasonInputV1,
    options: { idempotencyKey: string },
  ): Promise<{
    account: AuthorEntitlementDocumentV1;
    identityMapping: CanonicalAuthorIdentityMappingV1;
  }>;
  revokeWorkspace(
    authorId: string,
    input: AuthorWorkspaceLifecycleReasonInputV1,
    options: { idempotencyKey: string },
  ): Promise<{
    account: AuthorEntitlementDocumentV1;
    identityMapping: CanonicalAuthorIdentityMappingV1;
  }>;
  reactivateWorkspace(
    authorId: string,
    input: AuthorWorkspaceLifecycleReasonInputV1,
    options: { idempotencyKey: string },
  ): Promise<{
    account: AuthorEntitlementDocumentV1;
    identityMapping: CanonicalAuthorIdentityMappingV1;
  }>;
}

export class ConnectedAuthorIdentityAdapter implements AuthorIdentityRepositoryAdapter {
  readonly kind = 'connected_backend' as const;
  readonly isAuthoritative = true;
  private readonly apiBaseUrl: string | null;
  private readonly getBearerToken: () => Promise<string | null>;

  constructor(options: {
    apiBaseUrl: string | null;
    getBearerToken?: () => Promise<string | null>;
  }) {
    this.apiBaseUrl = options.apiBaseUrl?.trim().replace(/\/+$/, '') || null;
    this.getBearerToken = options.getBearerToken ?? (async () => null);
  }

  get isConfigured(): boolean {
    return Boolean(this.apiBaseUrl);
  }

  private request<T>(path: string, init: RequestInit): Promise<T> {
    return fetchConnectedJson<T>(
      this.apiBaseUrl,
      this.getBearerToken,
      'Central identity and author activation',
      path,
      init,
    );
  }

  getAuthorAccountOverview(authorId: string): Promise<AuthorAccountOverviewV1> {
    return this.request(`/api/v1/author-accounts/${encodeURIComponent(authorId)}`, {
      method: 'GET',
    });
  }

  async listAuditEvents(authorId: string): Promise<BackendAuditEventDocumentV1[]> {
    const res = await this.request<{ events: BackendAuditEventDocumentV1[] }>(
      `/api/v1/author-accounts/${encodeURIComponent(authorId)}/audit`,
      { method: 'GET' },
    );
    return res.events;
  }

  issueInvitation(
    authorId: string,
    input: IssueAuthorInvitationInputV1,
    options: { idempotencyKey: string },
  ): Promise<IssueAuthorInvitationResultV1> {
    return this.request(`/api/v1/author-accounts/${encodeURIComponent(authorId)}/invitations`, {
      method: 'POST',
      headers: { 'idempotency-key': options.idempotencyKey },
      body: JSON.stringify(input),
    });
  }

  revokeInvitation(
    invitationId: string,
    reason: string,
  ): Promise<{ invitation: Record<string, unknown> }> {
    return this.request(`/api/v1/author-invitations/${encodeURIComponent(invitationId)}/revoke`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }

  acceptInvitation(
    input: AcceptAuthorInvitationInputV1,
    options: { idempotencyKey: string },
  ): Promise<AcceptAuthorInvitationResultV1> {
    return this.request('/api/v1/author-invitations/accept', {
      method: 'POST',
      headers: { 'idempotency-key': options.idempotencyKey },
      body: JSON.stringify(input),
    });
  }

  linkVerifiedCustomer(
    authorId: string,
    input: LinkVerifiedCustomerAccountInputV1,
    options: { idempotencyKey: string },
  ): Promise<{
    authorId: string;
    customerAccountId: string;
    bookstoreCustomerEligible: boolean;
    account: AuthorEntitlementDocumentV1 | null;
    identityMapping: CanonicalAuthorIdentityMappingV1;
  }> {
    return this.request(`/api/v1/author-accounts/${encodeURIComponent(authorId)}/link-customer`, {
      method: 'POST',
      headers: { 'idempotency-key': options.idempotencyKey },
      body: JSON.stringify(input),
    });
  }

  activateWorkspace(
    authorId: string,
    input: ActivateAuthorWorkspaceInputV1,
    options: { idempotencyKey: string },
  ): Promise<{
    activated: boolean;
    account: AuthorEntitlementDocumentV1;
    identityMapping: CanonicalAuthorIdentityMappingV1;
  }> {
    return this.request(`/api/v1/author-accounts/${encodeURIComponent(authorId)}/activate`, {
      method: 'POST',
      headers: { 'idempotency-key': options.idempotencyKey },
      body: JSON.stringify(input),
    });
  }

  suspendWorkspace(
    authorId: string,
    input: AuthorWorkspaceLifecycleReasonInputV1,
    options: { idempotencyKey: string },
  ): Promise<{
    account: AuthorEntitlementDocumentV1;
    identityMapping: CanonicalAuthorIdentityMappingV1;
  }> {
    return this.request(`/api/v1/author-accounts/${encodeURIComponent(authorId)}/suspend`, {
      method: 'POST',
      headers: { 'idempotency-key': options.idempotencyKey },
      body: JSON.stringify(input),
    });
  }

  revokeWorkspace(
    authorId: string,
    input: AuthorWorkspaceLifecycleReasonInputV1,
    options: { idempotencyKey: string },
  ): Promise<{
    account: AuthorEntitlementDocumentV1;
    identityMapping: CanonicalAuthorIdentityMappingV1;
  }> {
    return this.request(`/api/v1/author-accounts/${encodeURIComponent(authorId)}/revoke`, {
      method: 'POST',
      headers: { 'idempotency-key': options.idempotencyKey },
      body: JSON.stringify(input),
    });
  }

  reactivateWorkspace(
    authorId: string,
    input: AuthorWorkspaceLifecycleReasonInputV1,
    options: { idempotencyKey: string },
  ): Promise<{
    account: AuthorEntitlementDocumentV1;
    identityMapping: CanonicalAuthorIdentityMappingV1;
  }> {
    return this.request(`/api/v1/author-accounts/${encodeURIComponent(authorId)}/reactivate`, {
      method: 'POST',
      headers: { 'idempotency-key': options.idempotencyKey },
      body: JSON.stringify(input),
    });
  }

  listAuthorDirectory(params?: { search?: string; completion?: string }): Promise<{
    items: Array<Record<string, unknown>>;
    total: number;
  }> {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.completion && params.completion !== 'all') qs.set('completion', params.completion);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request(`/api/v1/authors${suffix}`, { method: 'GET' });
  }

  getAdminAuthorProfile(authorId: string): Promise<{ author: Record<string, unknown> }> {
    return this.request(`/api/v1/authors/${encodeURIComponent(authorId)}/profile`, {
      method: 'GET',
    });
  }

  updateAdminAuthorProfile(
    authorId: string,
    patch: Record<string, unknown>,
  ): Promise<{ author: Record<string, unknown>; bankVerificationInvalidated?: boolean }> {
    return this.request(`/api/v1/authors/${encodeURIComponent(authorId)}/profile`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  setAdminAuthorPublicVisibility(
    authorId: string,
    input: {
      showOnOurAuthors: boolean;
      allowIncomplete?: boolean;
      category?: string;
      role?: string;
      displayOrder?: number;
    },
  ): Promise<{ author: Record<string, unknown> }> {
    return this.request(`/api/v1/authors/${encodeURIComponent(authorId)}/public-visibility`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  }

  setAdminRoyaltyPortalAccess(
    authorId: string,
    enabled: boolean,
  ): Promise<{ author: Record<string, unknown> }> {
    return this.request(`/api/v1/authors/${encodeURIComponent(authorId)}/royalty-access`, {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    });
  }

  updateAdminAuthorBio(
    authorId: string,
    bio: string,
  ): Promise<{ author: Record<string, unknown> }> {
    return this.request(`/api/v1/authors/${encodeURIComponent(authorId)}/bio`, {
      method: 'PATCH',
      body: JSON.stringify({ bio }),
    });
  }

  setAdminBankVerification(
    authorId: string,
    decision: 'verify' | 'invalidate',
    note?: string,
  ): Promise<{ author: Record<string, unknown> }> {
    return this.request(`/api/v1/authors/${encodeURIComponent(authorId)}/bank-verification`, {
      method: 'POST',
      body: JSON.stringify({ decision, ...(note ? { note } : {}) }),
    });
  }

  activateProfileFromVerifiedAgreement(
    authorId: string,
    input: { agreementId?: string; publishingRequestId?: string },
  ): Promise<{ newlyUnlocked: boolean; author: Record<string, unknown> }> {
    return this.request(
      `/api/v1/authors/${encodeURIComponent(authorId)}/activate-profile-from-agreement`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
  }
}

export class ConnectedAuthorPortalAdapter {
  readonly kind = 'connected_backend' as const;
  readonly isAuthoritative = true;
  private readonly apiBaseUrl: string | null;
  private readonly getBearerToken: () => Promise<string | null>;

  constructor(options: {
    apiBaseUrl: string | null;
    getBearerToken?: () => Promise<string | null>;
  }) {
    this.apiBaseUrl = options.apiBaseUrl?.trim().replace(/\/+$/, '') || null;
    this.getBearerToken = options.getBearerToken ?? (async () => null);
  }

  get isConfigured(): boolean {
    return Boolean(this.apiBaseUrl);
  }

  private request<T>(path: string, init: RequestInit): Promise<T> {
    return fetchConnectedJson<T>(
      this.apiBaseUrl,
      this.getBearerToken,
      'Author Portal UID workspace',
      path,
      init,
    );
  }

  async getProfile(): Promise<AuthorPortalWorkspacePayloadV1['author'] & Record<string, unknown>> {
    const result = await this.request<{
      author: AuthorPortalWorkspacePayloadV1['author'] & Record<string, unknown>;
    }>('/api/v1/author-portal/profile', { method: 'GET' });
    return result.author;
  }

  async updateProfile(patch: Record<string, unknown>): Promise<{
    author: AuthorPortalWorkspacePayloadV1['author'] & Record<string, unknown>;
    bankVerificationInvalidated: boolean;
  }> {
    return this.request('/api/v1/author-portal/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  getWorkspace(): Promise<AuthorPortalWorkspacePayloadV1> {
    return this.request('/api/v1/author-portal/workspace', { method: 'GET' });
  }

  async getProject(projectId: string): Promise<Record<string, unknown>> {
    const res = await this.request<{ project: Record<string, unknown> }>(
      `/api/v1/author-portal/projects/${encodeURIComponent(projectId)}`,
      { method: 'GET' },
    );
    return res.project;
  }
}


