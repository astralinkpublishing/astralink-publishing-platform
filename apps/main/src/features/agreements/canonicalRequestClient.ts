export interface CanonicalRequestTarget {apiUrl:string;authorPortalUrl:string}
export interface CanonicalPlan {planId:string;version:string;planName:string;basePricePaise:number;currency:'INR';includedAuthorCopies:number;royaltyTerms:string;publishingTimeline:string;includedServices?:string[];deliverables?:string[];isInternalTestPlan?:boolean;testEnvironmentOnly?:boolean}
export interface CanonicalRequestInput {promoCode?:string;promoRevision?:number;planId:string;planVersion:string;authorName:string;authorPhone:string;penName?:string;billingAddress?:string;bookTitle:string;language:string;genre?:string;pageCount:number|null;requirements:string;manuscriptSummary?:string;planCustomizationComment?:string;agreementCustomizationComment?:string}
export interface CanonicalRequestReceipt {id:string;bookTitle:string;planName:string;status:'received'}
export const requestStatusLabels = {
 received: 'Request received',
 preparing: 'Agreement in preparation',
 invitation_required: 'Invitation required',
 ready: 'Ready for your review',
 changes_requested: 'Changes requested',
 completed: 'Agreement signed',
 closed: 'Request closed',
} as const;
export type AgreementProgress = {
  milestone:'submitted'|'review'|'approved'|'signing'|'signed'|'closed'|'verification_required';
  executionVerified:boolean;
  awaitingParty?:'author'|'publisher';
  executionRef?:string;
};
export interface CanonicalRequestStatus {
 agreementId: string;
 bookTitle: string;
 planName: string;
 status: keyof typeof requestStatusLabels;
 progress?:AgreementProgress;
 isInternalTestRecord?:boolean;
 planId?:string;
 returnedNote?:string;
 returnedAt?:string;
 requestRevision?:number;
 authorName?:string;
 authorPhone?:string;
 customRequirements?:string;
 identityLocked?:boolean;
}
export interface LinkedAuthorIdentity {
 authorId: string;
 name: string;
 email: string;
 phone?: string;
}
export class CanonicalRequestError extends Error {constructor(public code:string,message:string){super(message);}}
function origin(raw:unknown){
 if(typeof raw!=='string'||!raw.trim())throw Error('Configure explicit canonical staging endpoints.');
 const u=new URL(raw);
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||u.pathname!=='/'||!u.hostname.includes('.')||/(^|\.)(localhost|local|test|example|invalid)$/.test(u.hostname)||/^(?:\d+\.){3}\d+$/.test(u.hostname))throw Error('Canonical requests require explicit HTTPS origin roots.');
 return u.origin;
}
export function validateCanonicalRequestTarget(input:{stagedAgreementsEnabled:boolean;combinedStaging:boolean;productionAgreementsEnabled:boolean;apiUrl?:string;authorPortalUrl?:string}):CanonicalRequestTarget{
 if(!input.stagedAgreementsEnabled||input.combinedStaging||input.productionAgreementsEnabled)throw Error('Canonical request intake is available only in the explicit staged agreement build.');
 const apiUrl=origin(input.apiUrl),authorPortalUrl=origin(input.authorPortalUrl);
 if(apiUrl===authorPortalUrl)throw Error('Use separate staging API and portal origins.');
 return {apiUrl,authorPortalUrl};
}
async function request(target:Pick<CanonicalRequestTarget,'apiUrl'>,token:string,path:string,init:RequestInit={},fetcher:typeof fetch=fetch){
 if(!token)throw new CanonicalRequestError('UNAUTHENTICATED','Sign in with your verified email.');
 const res=await fetcher(target.apiUrl+'/api/v1/'+path,{...init,cache:'no-store',credentials:'omit',redirect:'error',headers:{'Authorization':'Bearer '+token,'Content-Type':'application/json',...init.headers}});
 const data=await res.json().catch(()=>null);
 if(!res.ok){
  const code=typeof data?.code==='string'?data.code:'SERVICE_UNAVAILABLE';
  const messages:Record<string,string>={PROMO_UNAVAILABLE:'Offer unavailable. Edit book details to remove the code or apply another offer.',INVALID_PROMO:'Check your promo code.',EMAIL_NOT_VERIFIED:'Verify your email before sending the request.',PLAN_VERSION_STALE:'The plan has changed. Refresh the current plans and select again.',DUPLICATE_ACTIVE_REQUEST:'A request for this book already exists. Check My Agreement in the Author Portal.',IDEMPOTENCY_CONFLICT:'The request details changed. Check My Agreement before submitting again.',FORBIDDEN:'This account cannot submit a publishing request.',VALIDATION_ERROR:'Please check the entered book and contact details.'};
  throw new CanonicalRequestError(code,messages[code]||'We could not confirm your request. Please retry or check My Agreement.');
 }
 return data;
}
function validateLinkedAuthor(value:unknown):LinkedAuthorIdentity|null{
 if(!value||typeof value!=='object')return null;
 const raw=value as Partial<LinkedAuthorIdentity>;
 if(typeof raw.authorId!=='string'||!raw.authorId||typeof raw.name!=='string'||!raw.name.trim()||typeof raw.email!=='string'||!raw.email.trim())return null;
 return {
  authorId:raw.authorId,
  name:raw.name.trim(),
  email:raw.email.trim().toLowerCase(),
  ...(typeof raw.phone==='string'&&raw.phone.trim()?{phone:raw.phone.trim()}:{}),
 };
}
export async function loadCanonicalIntakeConfig(target:CanonicalRequestTarget,token:string,fetcher?:typeof fetch):Promise<{plans:CanonicalPlan[];linkedAuthor:LinkedAuthorIdentity|null}>{
 const result=await request(target,token,'website-publishing-plans',{},fetcher);
 const strings=(value:unknown)=>value===undefined||(Array.isArray(value)&&value.every(item=>typeof item==='string'));
 if(!Array.isArray(result?.plans)||!result.plans.every((p:CanonicalPlan)=>p&&typeof p.planId==='string'&&Boolean(p.planId)&&typeof p.version==='string'&&Boolean(p.version)&&typeof p.planName==='string'&&Boolean(p.planName)&&p.currency==='INR'&&Number.isSafeInteger(p.basePricePaise)&&p.basePricePaise>=0&&strings(p.includedServices)&&strings(p.deliverables)&&(p.includedAuthorCopies===undefined||(Number.isSafeInteger(p.includedAuthorCopies)&&p.includedAuthorCopies>=0))&&(p.royaltyTerms===undefined||typeof p.royaltyTerms==='string')&&(p.publishingTimeline===undefined||typeof p.publishingTimeline==='string'))||new Set(result.plans.map((p:CanonicalPlan)=>p.planId)).size!==result.plans.length)throw new CanonicalRequestError('INVALID_RESPONSE','Current publishing plans are unavailable.');
 return {plans:result.plans,linkedAuthor:validateLinkedAuthor(result.linkedAuthor)};
}
export async function loadCanonicalPlans(target:CanonicalRequestTarget,token:string,fetcher?:typeof fetch):Promise<CanonicalPlan[]>{
 const {plans}=await loadCanonicalIntakeConfig(target,token,fetcher);
 return plans;
}
export async function submitCanonicalRequest(target:CanonicalRequestTarget,token:string,input:CanonicalRequestInput,key:string,fetcher?:typeof fetch):Promise<CanonicalRequestReceipt>{
 const result=await request(target,token,'website-publishing-requests',{method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify(input)},fetcher);
 const r=result?.request;
 if(!r||typeof r.id!=='string'||typeof r.bookTitle!=='string'||typeof r.planName!=='string'||r.status!=='received')throw new CanonicalRequestError('INVALID_RESPONSE','Request confirmation unavailable. Check My Agreement.');
 return {id:r.id,bookTitle:r.bookTitle,planName:r.planName,status:r.status};
}

export async function loadCanonicalRequestStatuses(target:Pick<CanonicalRequestTarget,'apiUrl'>,token:string,fetcher?:typeof fetch):Promise<{requests:CanonicalRequestStatus[];truncated:boolean}>{
 const result=await request(target,token,'my-agreement-requests',{},fetcher);
 if(typeof result?.truncated!=='boolean'||!Array.isArray(result.requests)||result.requests.length>50) {
  throw new CanonicalRequestError('INVALID_RESPONSE','Publishing request status is unavailable.');
 }
 const milestonesByStatus:Record<CanonicalRequestStatus['status'],readonly AgreementProgress['milestone'][]>={
  received:['submitted'],preparing:['review'],changes_requested:['review'],ready:['approved','signing'],invitation_required:['approved','signing'],completed:['signed','verification_required'],closed:['closed'],
 };
 const requests=result.requests.map((row:CanonicalRequestStatus)=>{
  if(!row||typeof row.agreementId!=='string'||typeof row.bookTitle!=='string'||typeof row.planName!=='string'||
     typeof row.status!=='string'||!Object.hasOwn(requestStatusLabels,row.status)) {
   throw new CanonicalRequestError('INVALID_RESPONSE','Publishing request status is unavailable.');
  }
  const {agreementId,bookTitle,planName,status}=row;
  const testMeta={...(row.isInternalTestRecord===true?{isInternalTestRecord:true}:{}),...(typeof row.planId==='string'?{planId:row.planId}:{})};
  const returnedMeta={
   ...(typeof row.returnedNote==='string'&&row.returnedNote.trim()?{returnedNote:row.returnedNote.trim()}:{}),
   ...(typeof row.returnedAt==='string'?{returnedAt:row.returnedAt}:{}),
   ...(typeof row.requestRevision==='number'&&Number.isSafeInteger(row.requestRevision)?{requestRevision:row.requestRevision}:{}),
   ...(typeof row.authorName==='string'?{authorName:row.authorName}:{}),
   ...(typeof row.authorPhone==='string'?{authorPhone:row.authorPhone}:{}),
   ...(typeof row.customRequirements==='string'?{customRequirements:row.customRequirements}:{}),
   ...(typeof row.identityLocked==='boolean'?{identityLocked:row.identityLocked}:{}),
  };
  const progress=row.progress;
  if(progress!==undefined){
   if(!progress||!milestonesByStatus[status].includes(progress.milestone)||
      typeof progress.executionVerified!=='boolean'||(progress.executionVerified!== (progress.milestone==='signed'))||
      (progress.executionVerified&&(status!=='completed'||typeof progress.executionRef!=='string'||!progress.executionRef))||
      (progress.awaitingParty!==undefined&&(progress.milestone!=='signing'||!['author','publisher'].includes(progress.awaitingParty))))throw new CanonicalRequestError('INVALID_RESPONSE','Agreement progress is unavailable.');
   return {agreementId,bookTitle,planName,status,...testMeta,...returnedMeta,progress:{milestone:progress.milestone,executionVerified:progress.executionVerified,...(progress.awaitingParty?{awaitingParty:progress.awaitingParty}:{}),...(progress.executionVerified?{executionRef:progress.executionRef}:{})}};
  }
  return {agreementId,bookTitle,planName,status,...testMeta,...returnedMeta};
 });
 return {requests,truncated:result.truncated};
}

export async function resubmitReturnedCanonicalRequest(
 target:Pick<CanonicalRequestTarget,'apiUrl'>,
 token:string,
 agreementId:string,
 input:{
  expectedRevision:number;
  bookTitle?:string;
  authorName?:string;
  authorPhone?:string;
  customRequirements?:string;
  authorReply?:string;
 },
 fetcher?:typeof fetch,
):Promise<{id:string;bookTitle:string;authorName:string;revision:number;stage:string}>{
 const result=await request(
  target,
  token,
  'publishing-requests/'+encodeURIComponent(agreementId)+'/author-resubmit',
  {method:'POST',body:JSON.stringify(input)},
  fetcher,
 );
 if(!result?.request||typeof result.request.id!=='string'){
  throw new CanonicalRequestError('INVALID_RESPONSE','Could not confirm your updated request.');
 }
 return result.request;
}

export interface PromoQuote {
 code:string;revision:number;planId:string;planVersion:string;originalPaise:number;discountPaise:number;payablePaise:number;test:boolean;
}
export async function quotePromo(target:Pick<CanonicalRequestTarget,'apiUrl'>,token:string,plan:CanonicalPlan,promoCode:string):Promise<PromoQuote>{
 const q=await request(target,token,'website-promo-quote',{method:'POST',
  body:JSON.stringify({planId:plan.planId,planVersion:plan.version,promoCode})});
 if(q?.code!==promoCode||!Number.isSafeInteger(q.revision)||q.planId!==plan.planId||q.planVersion!==plan.version||q.originalPaise!==plan.basePricePaise||
    !Number.isSafeInteger(q.discountPaise)||q.discountPaise<1||!Number.isSafeInteger(q.payablePaise)||
    q.payablePaise<0||q.test!==(q.payablePaise===0)||q.payablePaise+q.discountPaise!==q.originalPaise)
  throw new Error('Offer details changed. Refresh plans and try again.');
 return q;
}
