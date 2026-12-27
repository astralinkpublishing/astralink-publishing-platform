import {createRoot} from 'react-dom/client';
import CanonicalAgreementReview from '../../../src/features/portal/CanonicalAgreementReview';
import type {PublishingOperationsAdapter,AgreementReview,SandboxPaymentAttempt} from '../../../src/backend/publishingOperations';
import '../../../src/styles/workspace.css';
let agreement={agreementId:'SYNTHETIC',requestRevision:4,approvedRevision:3,approvedCanonicalSha256:'fixture',signingWindowExpiresAt:'2027-12-31T00:00:00Z',stage:'awaiting_signature',authorReview:null,signingAuthority:'trusted_server_only',executionMode:'first_party',signatureOrder:'publisher_first',firstPartySigningAvailable:true,publisherSignature:{typedName:'Synthetic Publisher',signedAt:'2026-12-08'},authorSignature:null,executed:false,pdfAvailable:false,progress:{milestone:'signing',executionVerified:false,awaitingParty:'author'},contract:{legalDocument:{format:'plain_text',text:'Synthetic approved publishing terms for browser tests.'},bookTitle:'Synthetic Book',authorName:'Test Writer',standardTermsRef:'Fixture',customRequirements:'',selectedPlanSnapshot:{planName:'Galaxy',version:'1',includedServices:['Cover']},negotiatedTerms:{agreedAmountPaise:399900,currency:'INR',includedAuthorCopies:5,royaltyTerms:'75%',publishingTimeline:'30 days',specialConditions:'',customizedDeliverables:['Cover'],additionalServices:[],negotiatedDiscountPaise:0,flexiblePaymentSchedule:{mode:'full',summary:'Full',installments:[]}},acceptedRequestedChanges:[]}} as AgreementReview;
let invited=new URLSearchParams(location.search).get('invitation')==='required';
const api={
 async invoices(projectId:string){
   if(projectId!=='FIXTURE-PROJECT')throw Error('Unexpected invoice project');
   return {items:[],nextCursor:null};
 },
 async financialRecords(id:string){
   if(id!==agreement.agreementId)throw Error('Unexpected agreement');
   return {items:[],nextCursor:null};
 },
 async acceptAgreementInvitation(id:string,code:string,key:string){if(id!=='AINV-FIXTURE'||code!=='fixture-only-invitation-code'||!key)throw Error('Invitation does not match your account.');invited=false;return {};},async listMyAgreementRequests(){if(agreement.authorReview?.decision==='changes_requested'){agreement={...agreement,approvedRevision:4,requestRevision:6,approvedCanonicalSha256:'fixture-revised',authorReview:null,progress:{milestone:'signing',executionVerified:false,awaitingParty:'author'}};}return {requests:[{agreementId:'SYNTHETIC',bookTitle:'Synthetic Book',planName:'Galaxy',status:invited?'invitation_required':agreement.executed?'completed':'ready',progress:agreement.progress},{agreementId:'PENDING',bookTitle:'Pending Book',planName:'Orbit',status:'received'}],truncated:false}},async listAgreementReviews(){return {agreements:invited?[]:[{agreementId:agreement.agreementId,bookTitle:'Synthetic Book',planName:'Galaxy',approvedRevision:agreement.approvedRevision,signingWindowExpiresAt:agreement.signingWindowExpiresAt,executed:agreement.executed}],truncated:false}},async getAgreementReview(){return {agreement}},async submitAgreementReview(_view:unknown,decision:'accepted'|'changes_requested',note:string){agreement={...agreement,requestRevision:agreement.requestRevision+1,authorReview:{decision,note,at:'2026-12-08'},progress:decision==='changes_requested'?{milestone:'review',executionVerified:false}:{milestone:'signing',executionVerified:false,awaitingParty:'author'}};return {agreement}},async signAgreement(_view:unknown,name:string,consent:boolean){if(name!=='Test Writer'||!consent)throw Error('Consent required');agreement={...agreement,executed:true,pdfAvailable:true,stage:'verified_execution',progress:{milestone:'signed',executionVerified:true,executionRef:'SYNTHETIC-R3'},authorSignature:{typedName:name,signedAt:'2026-12-08'}};return {agreement}},async getAgreementPaymentSummary(){if(!agreement.executed)throw Error('Sign first');return {agreementId:agreement.agreementId,agreementRevision:agreement.approvedCanonicalSha256,projectId:'FIXTURE-PROJECT',currency:'INR',agreedTotalPaise:399900,paidPaise:100000,outstandingPaise:299900,status:'outstanding',paymentCollectionEnabled:false,paymentMode:'gateway_unconfigured',canPrepare:false,installments:[{id:'I-1',label:'First payment',dueDate:'2026-12-15',amountPaise:399900,paidPaise:100000,status:'partial'}],signedSchedule:{mode:'full',summary:'Full payment',installments:[]},invoiceReferences:[]};},async downloadAgreementPdf(){}} as unknown as PublishingOperationsAdapter;
const sandbox=new URLSearchParams(location.search).has('sandbox');
let attempt:SandboxPaymentAttempt|null=null;
let paid=0;
const sandboxApi={
 ...api,
 async getAgreementPaymentSummary(){
  const data=await api.getAgreementPaymentSummary('SYNTHETIC');
  return {...data,paidPaise:paid,outstandingPaise:399900-paid,paymentMode:'sandbox' as const,status:paid===399900?'settled' as const:'outstanding' as const};
 },
 async sandboxPaymentDetails(){
  return {attempt,planRevision:1,outstandingPaise:399900-paid,canStart:!attempt,canResume:attempt?.status==='session_linked',
    accountId:'12345678',widgetKey:'synthetic-widget',payments:paid?[{id:'fixture-payment',amountPaise:paid,recordedAt:'2026-12-09T08:00:00.000Z'}]:[],historyTruncated:false};
 },
 async startSandboxPayment(_id:string,input:{amountPaise?:number}){
  attempt={attemptId:'FIXTURE-ATTEMPT',sessionId:'FIXTURE-SESSION',status:'session_linked',amountPaise:input.amountPaise??399900,currency:'INR'};
  return attempt;
 },
 async recoverSandboxPayment(){
  if(!attempt)return {status:'no_attempt'};
  if(!(window as Window & {sandboxFixtureCaptured?:boolean}).sandboxFixtureCaptured)return {...attempt,status:'pending'};
  paid=attempt.amountPaise;
  attempt={...attempt,status:'settled'};
  return attempt;
 },
} as PublishingOperationsAdapter;
if(sandbox)agreement={...agreement,executed:true,pdfAvailable:true,stage:'verified_execution',progress:{milestone:'signed',executionVerified:true,executionRef:'SYNTHETIC-R3'},authorSignature:{typedName:'Test Writer',signedAt:'2026-12-08'}};
createRoot(document.getElementById('root')!).render(<CanonicalAgreementReview api={sandbox?sandboxApi:api} standalone/>);
