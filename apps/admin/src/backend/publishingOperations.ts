import {previewBlob} from '../domain/privatePreview.ts';
import {saveSignedAgreement,verifiedAgreementBlob,type SignedAgreementPdf} from '../domain/signedAgreementPdf.ts';
import { publishingOrigin } from '../domain/publishingOrigin.ts';
import {fetchConnectedJson} from './repositories';
import type {SignatureAppearance} from '../features/agreements/signatureAppearance';
import type {Project} from '../features/projects/projectModel';
import type {BookProductionNotification, BookProductionState} from '../features/projects/bookProductionModel';
import type {CoverDesignBrief, AuthorProfileUpdateRequest, ManuscriptSubmission} from '../features/submissions/types';

export type SubmissionKind = 'manuscript' | 'cover_brief' | 'profile_update' | 'author_correction';
export type SubmissionStatus = 'pending_review' | 'under_review' | 'corrections_requested' | 'resubmitted' | 'approved' | 'rejected';
export type FileCategory =
  | 'manuscript'
  | 'cover_reference'
  | 'cover_reference_image'
  | 'cover_sample'
  | 'book_draft'
  | 'isbn_allotment'
  | 'publishing_invoice'
  | 'profile_photo'
  | 'supporting_document'
  | 'design'
  | 'proof'
  | 'production';
export type PrivateFile = {
  id:string; name:string; size:number; category:FileCategory; version:number; seriesId:string;
  previousFileId:string|null; status:'awaiting_upload'|'quarantined'|'approved'|'rejected'; revision:number;
};
export type ConnectedSubmission = Partial<Pick<ManuscriptSubmission,'fileName'|'externalUrl'|'submissionNotes'>> &
  Partial<Pick<CoverDesignBrief,'conceptDescription'>> & Partial<Pick<AuthorProfileUpdateRequest,'proposedBio'>> & {
  id:string; kind:SubmissionKind; projectId:string; versionNumber:number; revision:number;
  workflowStatus:SubmissionStatus; submittedAt:string; authorFeedback:string; internalNotes?:string;
  reviewerUid?:string|null; supportingFileIds:string[]; fileId?:string|null; photoFileId?:string|null;
  externalLinks:string[]; correctionText?:string;
};
export type OperationalTask = {
  id:string; projectId:string; kind:string; sourceKind:SubmissionKind|'milestone'; sourceId:string;
  due:string; state:'pending'|'in_progress'|'awaiting_author'; priority:'high'|'normal'; assignee:string|null;
};
type ProjectSummary = Pick<Project,'id'|'title'|'target'|'stage'> & {progress:number;coordinatorUid:string|null};
export type OperationsDashboard = {
  asOf:string; truncated:boolean; activeProjects:ProjectSummary[]; intervention:ProjectSummary[]; deadlines:ProjectSummary[];
  pendingManuscripts:OperationalTask[]; reviewQueue:OperationalTask[]; pendingAuthorApprovals:OperationalTask[];
  overdue:OperationalTask[]; upcoming:OperationalTask[]; open:OperationalTask[]; coordinatorWorkload:{uid:string;projects:number}[];
};
export type Page<T> = {items:T[];nextCursor:string|null};

export function publishingApiUrl() {
  if (import.meta.env.MODE === 'ppms-preview') return null;
  if (import.meta.env.MODE === 'ppms-emulator') return 'http://127.0.0.1:3101';
  if (
    import.meta.env.DEV &&
    import.meta.env.VITE_DEV_PREVIEW_PUBLISHING_API === 'true' &&
    typeof window !== 'undefined' &&
    window.location?.origin
  ) {
    return window.location.origin;
  }
  const explicit = import.meta.env.VITE_PUBLISHING_API_URL?.trim();
  if (explicit === 'same-origin' && ['/author-portal/', '/admin/'].includes(import.meta.env.BASE_URL) && typeof window !== 'undefined') {
    return publishingOrigin(window.location.origin);
  }
  return publishingOrigin(explicit);
}

export type InternalTestPlanConfig = {
  planId: string;
  planName: string;
  basePricePaise: number;
  currency: 'INR';
  environmentAllowed: boolean;
  enabled: boolean;
  allowedEmails: string[];
  updatedAt: string | null;
  updatedByUid: string | null;
};

export type ZeroDueTestSettlementResult = {
  settled: boolean;
  replayed?: boolean;
  settlementId: string;
  agreementId: string;
  projectId: string;
  bookId: string;
  paymentMode: 'zero_due_test';
  isInternalTestRecord: true;
  excludeFromCommercialReporting: true;
};

export type PaymentAcknowledgment={id:string;amountPaise:number;currency:'INR';method:string;recordedAt:string;status:'recorded'|'verified'|'refunded'|'reversed';originalStatus:string;correction:null|{id:string;amountPaise:number;currency:'INR';method:string;recordedAt:string;status:'refunded'|'reversed'};agreementId:string;projectId:string;kind:'payment_acknowledgment';isTaxDocument:false};
export type AgreementPaymentSummary={
  razorpayLink?:{reference?:string;checkoutUrl?:string;awaitingConfirmation?:boolean};
  razorpayTestBalance?:{checkoutUrl?:string;status:'issued'|'partially_paid'|'paid';paidPaise:number;outstandingPaise:number};
  agreementId:string;agreementRevision:string;projectId:string|null;currency:'INR';agreedTotalPaise:number;paidPaise:number|null;outstandingPaise:number|null;status:'awaiting_project'|'awaiting_schedule'|'reconciliation_required'|'settled'|'outstanding';paymentCollectionEnabled:false;paymentMode:'gateway_unconfigured'|'offline_recorded_by_staff'|'sandbox'|'zero_due_test';isInternalTestRecord?:boolean;excludeFromCommercialReporting?:boolean;canSettleZeroDueTest?:boolean;canPrepare:boolean;installments:{id:string;label:string;dueDate:string;amountPaise:number;paidPaise:number;status:string}[];signedSchedule:{mode:string;summary:string;installments:{id:string;label:string;dueDate:string|null;amountPaise:number;trigger:string}[]};invoiceReferences:string[]};
export type SandboxPaymentAttempt={attemptId:string;status:'session_requested'|'session_linked'|'settled'|'expired'|'needs_review'|'pending';amountPaise:number;currency:'INR';sessionId?:string};
export type SandboxPaymentDetails={attempt:SandboxPaymentAttempt|null;planRevision:number;outstandingPaise:number;canStart:boolean;canResume:boolean;accountId:string;widgetKey:string;payments:{id:string;amountPaise:number;recordedAt:string}[];historyTruncated:boolean};
export type AgreementProgress = {
  milestone:'submitted'|'review'|'approved'|'signing'|'signed'|'closed'|'verification_required';
  executionVerified:boolean;
  awaitingParty?:'author'|'publisher';
  executionRef?:string;
};
export type AgreementRequestStatus={
  agreementId:string;
  projectId?:string|null;
  bookTitle:string;
  planName:string;
  planId?:string;
  isInternalTestRecord?:boolean;
  authorName?:string;
  authorPhone?:string;
  penName?:string;
  billingAddress?:string;
  manuscriptSummary?:string;
  customRequirements?:string;
  agreedAmountPaise?:number;
  basePricePaise?:number;
  includedAuthorCopies?:number;
  royaltyTerms?:string;
  publishingTimeline?:string;
  includedServices?:string[];
  deliverables?:string[];
  approvedRevision?:number|null;
  updatedAt?:string;
  returnedNote?:string;
  returnedAt?:string;
  requestRevision?:number;
  identityLocked?:boolean;
  status:'received'|'preparing'|'changes_requested'|'ready'|'invitation_required'|'completed'|'closed';
  progress?:AgreementProgress;
};
export type AgreementReviewSummary = {
  agreementId: string; bookTitle: string; planName: string; approvedRevision: number; signingWindowExpiresAt: string; executed?:boolean;
};
export type AdminSupportTicket = {
  id: string;
  authorId: string;
  authorName?: string;
  authorEmail?: string;
  authorPhone?: string;
  projectId: string | null;
  subject: string;
  category: import('../features/support/supportModel').Category;
  priority: import('../features/support/supportModel').Priority;
  state: import('../features/support/supportModel').State;
  source: 'portal_demo' | 'manual_demo';
  createdAt: string;
  updatedAt: string;
  revision: number;
  messages: import('../features/support/supportModel').Message[];
  events: Array<{ revision: number; action: string; at: string }>;
};

export type AgreementReview = {
  authorId?: string | null;
  authorEmail?: string;
  authorPhone?: string;
  penName?: string;
  billingAddress?: string;
  language?: string;
  genre?: string;
  authorGovtId?: string;
  manuscriptSummary?: string;
  clauseProposals?:import('./contracts').AgreementClauseProposal[];
  planCustomizationThread?:import('./contracts').AgreementCustomizationCommentV1[];
  agreementCustomizationThread?:import('./contracts').AgreementCustomizationCommentV1[];
  agreementId: string; requestRevision: number; approvedRevision: number; approvedCanonicalSha256: string;
  signingWindowExpiresAt: string; stage: 'awaiting_signature' | 'verified_execution' | 'awaiting_payment' | 'author_activation' | 'signed';
  authorReview: { decision: 'accepted' | 'changes_requested'; note: string; at: string } | null;
  signingAuthority: 'trusted_server_only';
  executionMode:'first_party'|'external'; firstPartySigningAvailable:boolean;
  signatureOrder?:'publisher_first'|'author_first'; publisherSignature?:{typedName:string;signedAt:string}|null;
  authorSignature:{typedName:string;signedAt:string}|null; executed:boolean; pdfAvailable:boolean; progress?:AgreementProgress;
  contract: {
    legalDocument?: {format:'plain_text';text:string};
    bookTitle: string; authorName: string; standardTermsRef: string; customRequirements: string;
    selectedPlanSnapshot: {
      planId?: string;
      planName: string;
      version: string;
      basePricePaise?: number;
      includedServices: string[];
      deliverables?: string[];
      includedAuthorCopies?: number;
      royaltyTerms?: string;
      publishingTimeline?: string;
    };
    negotiatedTerms: {
      agreedAmountPaise: number; currency: 'INR'; includedAuthorCopies: number; royaltyTerms: string;
      publishingTimeline: string; specialConditions: string; customizedDeliverables: string[];
      additionalServices: { id: string; name: string; pricePaise: number }[];
      negotiatedDiscountPaise: number;
      flexiblePaymentSchedule: { mode: string; summary: string; installments: {id:string;label:string;amountPaise:number;dueDate:string|null;trigger:string}[] };
    };
    acceptedRequestedChanges: {id:string;summary:string;decisionNote:string}[];
  };
};

export type WebsitePublishingPlan = {
  planId: string;
  version: string;
  planName: string;
  basePricePaise: number;
  currency: 'INR';
  includedServices: string[];
  deliverables: string[];
  includedAuthorCopies: number;
  royaltyTerms: string;
  publishingTimeline: string;
  isInternalTestPlan?: boolean;
  testEnvironmentOnly?: boolean;
  excludeFromCommercialReporting?: boolean;
};

export class PublishingOperationsAdapter {
  readonly configured: boolean;
  private readonly base: string | null;

  constructor(private readonly getToken: () => Promise<string | null>) {
    this.base = publishingApiUrl()?.replace(/\/+$/,'') || null;
    this.configured = Boolean(this.base);
  }

  private request<T>(path: string, method = 'GET', payload?: unknown, key: string = crypto.randomUUID()) {
    return fetchConnectedJson<T>(this.base,this.getToken,'Publishing operations','/api/v1'+path,{
      method,headers:method==='GET' ? {} : {'idempotency-key':key},
      body:payload === undefined ? undefined : JSON.stringify(payload),
    });
  }

  listPromoCodes() {
    return this.request<{
      plans:{planId:string;planName:string;basePricePaise:number}[];
      offers:{code:string;planId:string;email:string;kind:'percent'|'fixed';value:number;expiresAt:string;
        uses:number;maxUses:number;active:boolean;revision:number;test:boolean;
        recent:{requestId:string;at:string;discountPaise:number;planId:string}[]}[];
      testEnabled:boolean;
    }>('/admin/promo-codes');
  }

  savePromoCode(input:unknown) {
    return this.request('/admin/promo-codes','POST',input);
  }

  listingDraft(authorId: string, projectId: string, body?: unknown) {
    return this.request<{revision:number;draft:import('../features/books/catalogueModel').BookListingDraft|null}>(
      '/authors/'+encodeURIComponent(authorId)+'/listing-drafts/'+encodeURIComponent(projectId),body?'POST':'GET',body,
    );
  }

  saveRoyalty(authorId: string, body: unknown) {
    return this.request<import('../features/royalties/royaltyWrite').LedgerPatch>(
      '/authors/'+encodeURIComponent(authorId)+'/royalties', 'POST', body,
    );
  }

  private projectPath(project: string) { return '/publishing-projects/'+encodeURIComponent(project); }

  acceptAgreementInvitation(invitationId:string, invitationToken:string, key:string) {
    return this.request<unknown>('/author-invitations/accept','POST',{invitationId,invitationToken},key);
  }
  listMyAgreementRequests(){return this.request<{requests:AgreementRequestStatus[];truncated:boolean}>('/my-agreement-requests');}
  resubmitReturnedRequest(
    id: string,
    input: {
      expectedRevision: number;
      authorName: string;
      authorPhone?: string;
      bookTitle: string;
      customRequirements?: string;
    },
  ) {
    return this.request<{ agreementId: string; status: string }>(
      '/publishing-requests/' + encodeURIComponent(id) + '/author-resubmit',
      'POST',
      input,
    );
  }
  getAgreementPaymentSummary(id:string){return this.request<AgreementPaymentSummary>('/publishing-requests/'+encodeURIComponent(id)+'/payment-summary');}
  financialRecords(id:string,cursor?:string){return this.request<{items:PaymentAcknowledgment[];nextCursor:string|null}>('/publishing-requests/'+encodeURIComponent(id)+'/financial-records'+(cursor?'?cursor='+encodeURIComponent(cursor):''));}
  financialRecord(id:string,recordId:string){return this.request<PaymentAcknowledgment>('/publishing-requests/'+encodeURIComponent(id)+'/financial-records/'+encodeURIComponent(recordId));}
  sandboxPaymentDetails(id:string){return this.request<SandboxPaymentDetails>('/publishing-requests/'+encodeURIComponent(id)+'/sandbox-checkout');}
  startSandboxPayment(id:string,input:{expectedPlanRevision:number;amountPaise?:number;installmentId?:string},key:string){
    return this.request<SandboxPaymentAttempt>('/publishing-requests/'+encodeURIComponent(id)+'/sandbox-checkout','POST',input,key);
  }
  recoverSandboxPayment(id:string){
    return this.request<SandboxPaymentAttempt|{status:'no_attempt'}>('/publishing-requests/'+encodeURIComponent(id)+'/sandbox-checkout/recover','POST');
  }
  listAgreementReviews() {
    return this.request<{agreements:AgreementReviewSummary[];truncated:boolean}>('/agreement-reviews');
  }
  getAgreementReview(id: string) {
    return this.request<{agreement:AgreementReview}>('/publishing-requests/'+encodeURIComponent(id)+'/agreement-review');
  }
  listWebsitePublishingPlans() {
    return this.request<{
      plans: WebsitePublishingPlan[];
      linkedAuthor?: {
        authorId: string;
        name: string;
        email: string;
        phone?: string;
      };
      agreementTemplate?: {
        publisherName: string;
        registeredAddress?: string;
        gstin?: string;
        publisherEmail?: string;
        publisherPhone?: string;
        publisherWebsite?: string;
        jurisdiction?: string;
        termsVersion: number;
        termsSections: Array<{ id: string; heading: string; body: string }>;
      };
    }>('/website-publishing-plans');
  }
  getInternalTestPlanConfig() {
    return this.request<InternalTestPlanConfig>('/admin/internal-test-plan');
  }
  updateInternalTestPlanConfig(input: { enabled: boolean; allowedEmails: string[] }) {
    return this.request<InternalTestPlanConfig>('/admin/internal-test-plan', 'PATCH', input);
  }
  settleZeroDueTest(id: string) {
    return this.request<ZeroDueTestSettlementResult>(
      '/publishing-requests/' + encodeURIComponent(id) + '/zero-due-test-settlement',
      'POST',
      {},
    );
  }
  createWebsitePublishingRequest(
    input: {
      planId: string;
      planVersion: string;
      authorName: string;
      authorPhone?: string;
      penName?: string;
      billingAddress?: string;
      bookTitle: string;
      language?: string;
      genre?: string;
      pageCount?: number;
      requirements?: string;
      manuscriptSummary?: string;
      planCustomizationComment?: string;
      agreementCustomizationComment?: string;
      promoCode?: string;
      promoRevision?: number;
    },
    key: string = crypto.randomUUID(),
  ) {
    return this.request<{id:string;stage:string;bookTitle:string;planName:string;created?:boolean;replayed?:boolean}>('/website-publishing-requests','POST',input,key);
  }
  submitAgreementReview(
    view: AgreementReview,
    decision: 'accepted'|'changes_requested',
    note: string,
    opts?: { planCustomizationComment?: string; agreementCustomizationComment?: string },
  ) {
    return this.request<{agreement:AgreementReview}>('/publishing-requests/'+encodeURIComponent(view.agreementId)+'/agreement-review','POST',{
      expectedRevision:view.requestRevision, approvedRevision:view.approvedRevision,
      approvedCanonicalSha256:view.approvedCanonicalSha256, decision, note,
      ...(opts?.planCustomizationComment !== undefined ? { planCustomizationComment: opts.planCustomizationComment } : {}),
      ...(opts?.agreementCustomizationComment !== undefined ? { agreementCustomizationComment: opts.agreementCustomizationComment } : {}),
    });
  }
  addCustomizationComment(
    id: string,
    expectedRevision: number,
    input: { thread: 'plan' | 'agreement'; body: string },
  ) {
    return this.request<{request: unknown; comment: import('./contracts').AgreementCustomizationCommentV1}>(
      '/publishing-requests/'+encodeURIComponent(id)+'/customization-comments',
      'POST',
      { expectedRevision, thread: input.thread, body: input.body },
    );
  }

  proposeClause(view:AgreementReview,input:{proposalId:string;start:number;end:number;originalText:string;proposedText:string;reason:string}){
    return this.request<{agreement:AgreementReview}>('/publishing-requests/'+encodeURIComponent(view.agreementId)+'/clause-proposals','POST',{...input,expectedRevision:view.requestRevision,approvedRevision:view.approvedRevision,approvedCanonicalSha256:view.approvedCanonicalSha256});
  }
  async signAgreement(view:AgreementReview,typedName:string,consent:boolean,appearance:SignatureAppearance|null=null){
    if (!consent || !typedName.trim()) throw new Error('Enter your name and confirm consent before signing.');
    if (!view.firstPartySigningAvailable || view.executionMode !== 'first_party' || view.stage !== 'awaiting_signature' ||
        view.authorReview?.decision === 'changes_requested' || view.clauseProposals?.some(item=>item.status==='pending')) {
      throw new Error('Refresh the agreement to check whether it is ready for signing.');
    }
    // Author-first agreements require a recorded review before the signature.
    // Only the request counter can change between the two operations.
    if (view.signatureOrder === 'author_first' && !view.authorReview) {
      const {agreement} = await this.submitAgreementReview(view,'accepted','');
      if (agreement.agreementId !== view.agreementId || agreement.approvedRevision !== view.approvedRevision ||
          agreement.approvedCanonicalSha256 !== view.approvedCanonicalSha256 || agreement.signatureOrder !== 'author_first' ||
          agreement.authorReview?.decision !== 'accepted' || agreement.stage !== 'awaiting_signature') {
        throw new Error('The agreement changed. Open the latest version and review it again.');
      }
      view = {...view,requestRevision:agreement.requestRevision};
    }
    return this.request<{agreement:AgreementReview}>('/publishing-requests/'+encodeURIComponent(view.agreementId)+'/author-signature','POST',{
      expectedRevision:view.requestRevision,approvedRevision:view.approvedRevision,approvedCanonicalSha256:view.approvedCanonicalSha256,typedName,consent,consentVersion:'1.0.0',appearance,...(view.signatureOrder==='publisher_first'?{acceptReview:true}:{}),
    });
  }
  async fetchAgreementPdfBlob(id:string,revision:number): Promise<{blob:Blob;name:string}> {
    const file=await this.request<SignedAgreementPdf>('/publishing-requests/'+encodeURIComponent(id)+'/agreement-pdf/'+revision);
    const blob=await verifiedAgreementBlob(file,id,revision);
    return {blob,name:file.name};
  }
  async downloadAgreementPdf(id:string,revision:number){
    const file=await this.request<SignedAgreementPdf>('/publishing-requests/'+encodeURIComponent(id)+'/agreement-pdf/'+revision);
    await saveSignedAgreement(file,id,revision);
  }

  dashboard() { return this.request<OperationsDashboard>('/publishing-operations/dashboard'); }
  getProject(project: string) { return this.request<Project>(this.projectPath(project)); }
  createProject(input: {authorId:string;title:string;plan:string;target:string;manualPublication?:{format:string;language:string}}, key: string) {
    return this.request<Project>('/publishing-projects','POST',input,key);
  }
  updateProject(project: string, action: 'assign'|'advance'|'schedule', input: Record<string,unknown>, key: string) {
    return this.request<Project>(this.projectPath(project)+'/'+action,'PATCH',input,key);
  }
  history(project: string, cursor: string | null) {
    return this.request<Page<{id:string;type:string;at:string}>>(this.projectPath(project)+'/history'+this.page(cursor));
  }

  private page(cursor: string | null) { return cursor ? '?cursor='+encodeURIComponent(cursor) : ''; }

  submissions(project: string, kind: SubmissionKind, cursor: string | null = null) {
    return this.request<Page<ConnectedSubmission> & {latest:ConnectedSubmission|null;approvedVersionId:string|null}>(this.projectPath(project)+'/submissions/'+kind+this.page(cursor));
  }
  submit(project: string, kind: SubmissionKind, payload: Record<string,unknown>, key: string) {
    return this.request<ConnectedSubmission>(this.projectPath(project)+'/submissions/'+kind,'POST',payload,key);
  }
  review(project: string, submission: ConnectedSubmission, input: Record<string,unknown>, key: string) {
    return this.request(this.projectPath(project)+'/submissions/'+submission.kind+'/'+encodeURIComponent(submission.id),
      'PATCH',{expectedRevision:submission.revision,...input},key);
  }

  invoices(project: string, cursor: string | null = null) {
    const query = new URLSearchParams({category:'publishing_invoice'});
    if (cursor) query.set('cursor', cursor);
    return this.request<Page<PrivateFile>>(this.projectPath(project) + '/files?' + query);
  }
  // Editorial staff must list only categories covered by manuscript review.
  async manuscriptFiles(project: string, cursor: string | null = null): Promise<Page<PrivateFile>> {
    const supporting = cursor?.startsWith('support:') ?? false;
    const query = new URLSearchParams({category: supporting ? 'supporting_document' : 'manuscript'});
    const token = supporting ? cursor?.slice('support:'.length) : cursor;
    if (token) query.set('cursor', token);
    const page = await this.request<Page<PrivateFile>>(this.projectPath(project)+'/files?'+query);
    if (supporting) return {...page, nextCursor: page.nextCursor ? 'support:'+page.nextCursor : null};
    if (page.nextCursor) return page;
    const attachments = await this.manuscriptFiles(project, 'support:');
    return {items:[...page.items, ...attachments.items], nextCursor:attachments.nextCursor};
  }
  files(project: string, cursor: string | null = null) {
    return this.request<Page<PrivateFile>>(this.projectPath(project)+'/files'+this.page(cursor));
  }
  reserve(project: string, file: File, category: FileCategory, key: string, previousFileId?: string) {
    return this.request<PrivateFile>(this.projectPath(project)+'/files','POST',
      {name:file.name,size:file.size,category,previousFileId},key);
  }
  clearFile(project: string, file: PrivateFile, key: string, shareInvoiceWithAuthor = false) {
    return this.request<PrivateFile>(this.projectPath(project)+'/files/'+encodeURIComponent(file.id)+'/review',
      'PATCH',{expectedRevision:file.revision,status:'approved',...(shareInvoiceWithAuthor ? {shareInvoiceWithAuthor:true} : {})},key);
  }
  rejectFile(project: string, file: PrivateFile, reason: string, key: string) {
    return this.request<PrivateFile>(this.projectPath(project)+'/files/'+encodeURIComponent(file.id)+'/review',
      'PATCH',{expectedRevision:file.revision,status:'rejected',reason},key);
  }
  async upload(project: string, record: PrivateFile, file: File, progress: (percent:number)=>void) {
    const token = this.base ? await this.getToken() : null;
    if (!token) throw new Error('Private storage is unavailable.');
    return new Promise<PrivateFile>((resolve,reject)=>{
      const xhr = new XMLHttpRequest();
      xhr.open('PUT',this.base+'/api/v1'+this.projectPath(project)+'/files/'+encodeURIComponent(record.id)+'/content');
      xhr.setRequestHeader('Authorization','Bearer '+token);
      xhr.setRequestHeader('Content-Type','application/octet-stream');
      xhr.timeout = 120_000;
      xhr.responseType = 'json';
      xhr.upload.onprogress = event=>{
        if (event.lengthComputable) progress(Math.round(100*event.loaded/event.total));
      };
      xhr.onload = ()=>{
        if (xhr.status === 200 && xhr.response) resolve(xhr.response as PrivateFile);
        else reject(new Error(xhr.response?.error || 'Upload failed. Retry the same file.'));
      };
      xhr.onerror = xhr.ontimeout = ()=>reject(new Error('Connection lost. Retry the same file.'));
      xhr.send(file);
    });
  }
  private async requestApprovedFile(project: string, id: string) {
    const path = this.projectPath(project)+'/files/'+encodeURIComponent(id);
    const {grant} = await this.request<{grant:string}>(path+'/download-grant','POST');
    const token = this.base ? await this.getToken() : null;
    if (!token) throw new Error('Sign in to download this file.');
    const result = await fetch(this.base+'/api/v1'+path+'/content',{
      cache:'no-store',redirect:'error',headers:{Authorization:'Bearer '+token,'X-Download-Grant':grant},
    });
    if (!result.ok) throw new Error('Download unavailable. Request a new download.');
    return result;
  }
  async readApprovedFile(project:string,id:string) {
    const result=await this.requestApprovedFile(project,id);
    return previewBlob(await result.blob());
  }
  async download(project:string,id:string,name:string) {
    const result=await this.requestApprovedFile(project,id);
    const url = URL.createObjectURL(await result.blob());
    const link = document.createElement('a');
    link.href=url;
    const encodedName=result.headers.get('Content-Disposition')?.match(/filename\*=UTF-8''(.+)$/i)?.[1];
    link.download=encodedName ? decodeURIComponent(encodedName) : name;
    link.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  async uploadAndClearStaffFile(
    project: string,
    file: File,
    category: FileCategory,
    onProgress: (percent: number) => void = () => undefined,
  ): Promise<PrivateFile> {
    const reserved = await this.reserve(project, file, category, crypto.randomUUID());
    const uploaded = await this.upload(project, reserved, file, onProgress);
    return this.clearFile(project, uploaded, crypto.randomUUID(), category === 'publishing_invoice');
  }

  getProduction(project: string) {
    return this.request<BookProductionState>(this.projectPath(project) + '/production');
  }

  updateDraftParts(project: string, payload: Record<string, unknown>, key: string = crypto.randomUUID()) {
    return this.request<BookProductionState>(
      this.projectPath(project) + '/production/draft-parts',
      'POST',
      payload,
      key,
    );
  }

  decideDraftPart(
    project: string,
    partId: string,
    payload: {
      decision: 'approved' | 'changes_requested';
      feedback?: string;
      version?: number;
      fileId?: string | null;
      correctionFileId?: string | null;
    },
    key: string = crypto.randomUUID(),
  ) {
    return this.request<BookProductionState>(
      this.projectPath(project) + '/production/draft-parts/' + encodeURIComponent(partId) + '/decision',
      'POST',
      payload,
      key,
    );
  }

  updateCover(project: string, payload: Record<string, unknown>, key: string = crypto.randomUUID()) {
    return this.request<BookProductionState>(
      this.projectPath(project) + '/production/cover',
      'POST',
      payload,
      key,
    );
  }

  updateIsbn(project: string, payload: Record<string, unknown>, key: string = crypto.randomUUID()) {
    return this.request<BookProductionState>(
      this.projectPath(project) + '/production/isbn',
      'POST',
      payload,
      key,
    );
  }

  updatePublishing(project: string, payload: Record<string, unknown>, key: string = crypto.randomUUID()) {
    return this.request<BookProductionState>(
      this.projectPath(project) + '/production/publishing',
      'POST',
      payload,
      key,
    );
  }

  notifications(cursor: string | null = null) {
    return this.request<Page<BookProductionNotification>>(
      '/publishing-notifications' + this.page(cursor),
    );
  }

  markNotificationRead(notificationId: string) {
    return this.request<BookProductionNotification>(
      '/publishing-notifications/' + encodeURIComponent(notificationId) + '/read',
      'PATCH',
    );
  }

  listMySupportTickets() {
    return this.request<{ items: AdminSupportTicket[] }>('/author-portal/support-tickets');
  }

  createMySupportTicket(
    payload: {
      projectId?: string | null;
      subject: string;
      category: string;
      priority: 'normal' | 'high';
      message: string;
    },
    key: string = crypto.randomUUID(),
  ) {
    return this.request<{ ticket: AdminSupportTicket }>(
      '/author-portal/support-tickets',
      'POST',
      payload,
      key,
    );
  }

  replyMySupportTicket(
    ticketId: string,
    payload: { message: string },
    key: string = crypto.randomUUID(),
  ) {
    return this.request<{ ticket: AdminSupportTicket }>(
      `/author-portal/support-tickets/${encodeURIComponent(ticketId)}/replies`,
      'POST',
      payload,
      key,
    );
  }

  listAdminSupportTickets() {
    return this.request<{ items: AdminSupportTicket[] }>('/support-tickets');
  }

  createAdminSupportTicket(
    payload: {
      authorId: string;
      projectId?: string | null;
      subject: string;
      category: string;
      priority: 'normal' | 'high';
      message: string;
      internal?: boolean;
    },
    key: string = crypto.randomUUID(),
  ) {
    return this.request<{ ticket: AdminSupportTicket }>('/support-tickets', 'POST', payload, key);
  }

  updateAdminSupportTicket(
    ticketId: string,
    payload: {
      expectedRevision?: number;
      text?: string;
      internal?: boolean;
      state?: string;
      priority?: 'normal' | 'high';
    },
  ) {
    return this.request<{ ticket: AdminSupportTicket }>(
      `/support-tickets/${encodeURIComponent(ticketId)}`,
      'PATCH',
      payload,
    );
  }

  readExistingRoyalties() {
    return this.request<{
      active: boolean;
      statements?: import('../features/portal/authorPortalModel').AuthorEarningsRow[];
    }>('/account/existing-royalties', 'POST', {});
  }

  listAdminRoyaltyBookConfigs() {
    return this.request<{
      items: import('../features/royalties/royaltySplitAndExport').BookRoyaltyConfig[];
    }>('/royalty-book-configs');
  }

  saveAdminRoyaltyBookConfig(
    projectId: string,
    payload: import('../features/royalties/royaltySplitAndExport').BookRoyaltyConfig,
  ) {
    return this.request<{
      config: import('../features/royalties/royaltySplitAndExport').BookRoyaltyConfig;
    }>(`/royalty-book-configs/${encodeURIComponent(projectId)}`, 'PUT', payload);
  }

  listMyRoyaltyBookConfigs() {
    return this.request<{
      items: import('../features/royalties/royaltySplitAndExport').BookRoyaltyConfig[];
    }>('/author-portal/royalty-book-configs');
  }

  getCertificateMasterSettings() {
    return this.request<{
      settings: import('../features/certificates/certificateModel').CertificateMasterSettings | null;
    }>('/certificate-settings');
  }

  saveCertificateMasterSettings(
    settings: import('../features/certificates/certificateModel').CertificateMasterSettings,
  ) {
    return this.request<{
      settings: import('../features/certificates/certificateModel').CertificateMasterSettings;
    }>('/certificate-settings', 'PUT', settings);
  }

  listStaffBookCertificates() {
    return this.request<{
      items: import('../features/certificates/certificateModel').BookCertificateRecord[];
    }>('/publishing-certificates');
  }

  saveStaffBookCertificate(
    projectId: string,
    payload: import('../features/certificates/certificateModel').BookCertificateRecord,
  ) {
    return this.request<{
      certificate: import('../features/certificates/certificateModel').BookCertificateRecord;
    }>(`/publishing-certificates/${encodeURIComponent(projectId)}`, 'PUT', payload);
  }

  listMyAuthorCertificates() {
    return this.request<{
      items: import('../features/certificates/certificateModel').BookCertificateRecord[];
      masterSettings: import('../features/certificates/certificateModel').CertificateMasterSettings | null;
    }>('/author-portal/certificates');
  }

  async listCanonicalAuthorsLookup(): Promise<
    Array<{ id: string; name: string; penName?: string; email?: string }>
  > {
    const [crmRes, dirRes] = await Promise.all([
      this.request<{
        items?: Array<{ id: string; name: string; penName?: string; email?: string }>;
      }>('/crm/authors?limit=100').catch(() => ({ items: [] })),
      this.request<{
        items?: Array<{ id: string; name: string; penName?: string; portalEmail?: string }>;
      }>('/authors').catch(() => ({ items: [] })),
    ]);
    const merged = new Map<
      string,
      { id: string; name: string; penName?: string; email?: string }
    >();
    for (const item of dirRes.items ?? []) {
      if (item?.id && item.name) {
        merged.set(item.id, {
          id: item.id,
          name: item.name,
          penName: item.penName,
          email: item.portalEmail,
        });
      }
    }
    for (const item of crmRes.items ?? []) {
      if (item?.id && item.name) {
        const prev = merged.get(item.id);
        merged.set(item.id, {
          id: item.id,
          name: item.name || prev?.name || '',
          penName: item.penName || prev?.penName,
          email: item.email || prev?.email,
        });
      }
    }
    return Array.from(merged.values());
  }

  async getCanonicalAuthorLookup(
    authorId: string,
  ): Promise<{ id: string; name: string; penName?: string; email?: string } | null> {
    if (!authorId.trim()) return null;
    const encoded = encodeURIComponent(authorId.trim());
    const crmRes = await this.request<{
      author?: { id: string; name: string; penName?: string; email?: string };
    }>(`/crm/authors/${encoded}`).catch(() => null);
    if (crmRes?.author?.name) {
      return {
        id: crmRes.author.id,
        name: crmRes.author.name,
        penName: crmRes.author.penName,
        email: crmRes.author.email,
      };
    }
    const profRes = await this.request<{
      author?: { id: string; name?: string; penName?: string; portalEmail?: string };
    }>(`/authors/${encoded}/profile`).catch(() => null);
    if (profRes?.author?.name) {
      return {
        id: profRes.author.id,
        name: profRes.author.name,
        penName: profRes.author.penName,
        email: profRes.author.portalEmail,
      };
    }
    return null;
  }

  quoteWebsitePromoCode(input: {
    planId: string;
    planVersion?: string;
    promoCode: string;
  }) {
    return this.request<{
      code: string;
      revision?: number;
      discountPaise: number;
      payablePaise?: number;
      finalPricePaise?: number;
      originalPaise?: number;
      test?: boolean;
    }>('/website-promo-quote', 'POST', {
      planId: input.planId,
      planVersion: input.planVersion,
      promoCode: input.promoCode,
    });
  }

  getStaffPlanCatalog() {
    return this.request<import('../features/plans/planCatalogModel').PlanCatalogConfig>(
      '/admin/plan-catalog',
    );
  }

  saveStaffPlanCatalog(payload: import('../features/plans/planCatalogModel').PlanCatalogConfig) {
    return this.request<import('../features/plans/planCatalogModel').PlanCatalogConfig>(
      '/admin/plan-catalog',
      'PUT',
      payload,
    );
  }

  listStaffEnquiries() {
    return this.request<{
      items: import('../features/plans/planCatalogModel').WebsiteEnquiryRecord[];
    }>('/enquiries');
  }

  updateStaffEnquiry(
    enquiryId: string,
    patch: {
      status?: import('../features/plans/planCatalogModel').EnquiryStatus;
      staffNotes?: string;
    },
  ) {
    return this.request<{
      enquiry: import('../features/plans/planCatalogModel').WebsiteEnquiryRecord;
    }>(`/enquiries/${encodeURIComponent(enquiryId)}`, 'PATCH', patch);
  }

  getStaffFinanceLedger() {
    return this.request<import('../features/finance/financeBillingModel').FinanceLedgerPayload>(
      '/finance/ledger',
    );
  }

  saveStaffFinanceInvoiceSettings(
    settings: import('../features/finance/financeBillingModel').FinanceInvoiceSettings,
  ) {
    return this.request<{
      settings: import('../features/finance/financeBillingModel').FinanceInvoiceSettings;
    }>('/finance/invoice-settings', 'PUT', settings);
  }

  recordStaffOfflinePayment(input: {
    projectId: string;
    agreementId?: string;
    amountPaise: number;
    packageAgreedPaise?: number;
    method: import('../features/finance/financeBillingModel').PaymentChannelMethod;
    referenceId: string;
    paidAt: string;
    buyerGstin?: string;
    notes?: string;
  }) {
    return this.request<{
      transaction: import('../features/finance/financeBillingModel').FinancePaymentTransaction;
      invoice: import('../features/finance/financeBillingModel').FinanceGstInvoiceRecord;
    }>('/finance/offline-payments', 'POST', input);
  }

  addStaffMiscOtherIncome(input: {
    title: string;
    category: string;
    amountPaise: number;
    receivedDate: string;
    reference?: string;
  }) {
    return this.request<{
      entry: import('../features/finance/financeBillingModel').MiscOtherIncomeEntry;
    }>('/finance/other-income', 'POST', input);
  }

  listMyAuthorInvoices() {
    return this.request<{
      invoices: import('../features/finance/financeBillingModel').FinanceGstInvoiceRecord[];
      transactions: import('../features/finance/financeBillingModel').FinancePaymentTransaction[];
      settings: import('../features/finance/financeBillingModel').FinanceInvoiceSettings;
      packageOverridesPaise: Record<string, number>;
      razorpayConfigured: boolean;
      razorpayMode?: 'test' | 'live' | 'unconfigured';
    }>('/author-portal/invoices');
  }

  createMyRazorpayOrder(input: {
    projectId?: string;
    agreementId?: string;
    amountPaise: number;
    packageAgreedPaise?: number;
  }) {
    return this.request<{
      keyId: string;
      mode?: 'test' | 'live' | 'unconfigured';
      orderId: string;
      projectId: string;
      agreementId?: string;
      amountPaise: number;
      currency: 'INR';
      bookTitle: string;
    }>('/author-portal/payments/create-order', 'POST', input);
  }

  verifyMyRazorpayPayment(input: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }) {
    return this.request<{
      transaction: import('../features/finance/financeBillingModel').FinancePaymentTransaction;
      invoice: import('../features/finance/financeBillingModel').FinanceGstInvoiceRecord;
      projectId?: string;
      replayed?: boolean;
    }>('/author-portal/payments/verify', 'POST', input);
  }

  listStaffChallenges() {
    return this.request<{
      challenges: import('../features/challenges/challengeModel').WritingChallengeRecord[];
      entries: import('../features/challenges/challengeModel').ChallengeParticipantEntry[];
    }>('/admin/challenges');
  }

  saveStaffChallenge(
    payload: import('../features/challenges/challengeModel').WritingChallengeRecord,
  ) {
    return this.request<{
      challenge: import('../features/challenges/challengeModel').WritingChallengeRecord;
    }>('/admin/challenges', 'PUT', payload);
  }

  addStaffChallengeOfflineEntry(
    challengeId: string,
    input: {
      authorName: string;
      penName?: string;
      email?: string;
      phone: string;
      state?: string;
      shippingAddress?: string;
      amountPaidPaise: number;
      paymentReference: string;
    },
  ) {
    return this.request<{
      entry: import('../features/challenges/challengeModel').ChallengeParticipantEntry;
    }>(`/admin/challenges/${encodeURIComponent(challengeId)}/offline-entry`, 'POST', input);
  }

  reviewStaffChallengeEntry(
    entryId: string,
    patch: {
      submissionState?: import('../features/challenges/challengeModel').ChallengeSubmissionState;
      editorialNote?: string;
      courierName?: string;
      trackingNumber?: string;
      issueCertificate?: boolean;
    },
  ) {
    return this.request<{
      entry: import('../features/challenges/challengeModel').ChallengeParticipantEntry;
    }>(`/admin/challenge-entries/${encodeURIComponent(entryId)}`, 'PATCH', patch);
  }

  bulkIssueStaffChallengeCertificates(challengeId: string) {
    return this.request<{ issuedCount: number }>(
      `/admin/challenges/${encodeURIComponent(challengeId)}/bulk-certificates`,
      'POST',
      {},
    );
  }

  listMyChallenges() {
    return this.request<{
      entries: import('../features/challenges/challengeModel').ChallengeParticipantEntry[];
      openChallenges: import('../features/challenges/challengeModel').WritingChallengeRecord[];
      invoices: import('../features/finance/financeBillingModel').FinanceGstInvoiceRecord[];
      invoiceSettings: import('../features/finance/financeBillingModel').FinanceInvoiceSettings | null;
      certificateMasterSettings: import('../features/certificates/certificateModel').CertificateMasterSettings | null;
    }>('/author-portal/challenges');
  }

  submitMyChallengeWriteup(
    entryId: string,
    payload: {
      penName: string;
      writeupTitle: string;
      writeupBody: string;
      authorShortBio: string;
    },
  ) {
    return this.request<{
      entry: import('../features/challenges/challengeModel').ChallengeParticipantEntry;
    }>(`/author-portal/challenges/${encodeURIComponent(entryId)}/writeup`, 'PUT', payload);
  }
}
