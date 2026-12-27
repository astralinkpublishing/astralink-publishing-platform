import {fetchConnectedJson} from './repositories';
import {publishingApiUrl} from './publishingOperations';

export type CommercialInstallment = {id:string;label:string;milestone:string;dueDate:string;
  amountPaise:number;paidPaise:number;status:string};
export type CommercialPlan = {id:string;projectId:string;revision:number;agreedTotalPaise:number;paidPaise:number;
  outstandingPaise:number;nextDueDate:string|null;reconciliationStatus:string;installments:CommercialInstallment[];
  approvedInvoiceReferences:string[];agreementId?:string;paymentEnvironment?:'sandbox'|'live'|'internal_test'|null;isInternalTestRecord?:boolean;excludeFromCommercialReporting?:boolean};
export type FinancialReviewResult={id:string;status:'review_recorded_not_issued'|'requires_accountant_decision';canIssue:false};
export type SavedFinancialReview=FinancialReviewResult&{kind:'invoice'|'credit';reviewedAt:string;reviewReference:string;totalPaise?:number;taxablePaise?:number;cgstPaise?:number;sgstPaise?:number;igstPaise?:number;classification?:string;rateBps?:number;mode?:string;supply?:string;planRevision?:number;current?:boolean;refundId?:string;invoiceReviewId?:string;refundAmountPaise?:number;reason?:string};
export type BooksReviewCheck={status:'matched';reviewId:string;invoiceId:string;totalPaise:number;taxPaise:number;paidPaise:number;outstandingPaise:number;checkedAt:string;canIssue:false;readOnly:true};
export type InvoiceReviewPreview={status:'review_only';currency:'INR';projectId:string;agreementId:string;agreementRevision:string;planRevision:number;classification:string;mode:'inclusive'|'exclusive';supply:'intra'|'inter';rateBps:number;taxablePaise:number;cgstPaise:number;sgstPaise:number;igstPaise:number;totalPaise:number;paidPaise:number;outstandingPaise:number;canIssue:false};
export type CopyEdition = {editionId:string;format:string;included:number;allocated:number;remaining:number;
  unitPricePaise:number|null;pricingRevision?:number|null;variantId?:string|null};
export type CopyOrder = {id:string;revision:number;editionId:string;status:string;paymentStatus:string;totalQuantity:number;
  totalPaise:number;deliveryAddress?:string;allocated:number;packed:number;dispatched:number;delivered:number;cancelled:number;inventoryPending:boolean;
  shipments:{id:string;courier:string;trackingNumber:string;quantity:number;deliveredAt:string|null}[];history:{status:string;at:string}[]};
export type SignedCommercialTerms={agreementId:string;includedAuthorCopies:number;royaltyTerms:string;productionScopeConfirmed:boolean;editions:{format:string;language:string;authorCopies:number}[]};
export type CommercialDashboard = {
  truncated:boolean;pendingCopyRequests:{id:string;projectId:string;totalQuantity:number}[];
  awaitingDispatch:{id:string;projectId:string;totalQuantity:number;dispatched:number}[];
  dues:CommercialPlan[];upcoming:CommercialPlan[];overdue:CommercialPlan[];reconciliation:CommercialPlan[];
  commercialApprovals:{id:string;bookTitle:string;revision:number}[];
};

export class CommercialOperationsAdapter {
  private readonly base=publishingApiUrl()?.replace(/\/+$/,'')??null;
  readonly configured=Boolean(this.base);

  constructor(private readonly token:()=>Promise<string|null>) {}

  private request<T>(path:string,method='GET',body?:unknown,key?:string) {
    return fetchConnectedJson<T>(this.base,this.token,'Commercial operations','/api/v1'+path,{
      method,body:body===undefined?undefined:JSON.stringify(body),
      headers:method==='GET'?{}:{'idempotency-key':key??crypto.randomUUID()},
    });
  }
  private path(projectId:string) {return '/publishing-projects/'+encodeURIComponent(projectId)+'/commercial';}
  dashboard() {return this.request<CommercialDashboard>('/commercial/dashboard');}
  signedTerms(id:string){return this.request<{terms:SignedCommercialTerms|null}>(this.path(id)+'/signed-terms');}
  catalog(id:string) {return this.request<{items:CopyEdition[]}>(this.path(id)+'/catalog');}
  orders(id:string,cursor?:string) {return this.request<{items:CopyOrder[];nextCursor:string|null}>(
    this.path(id)+'/orders'+(cursor?'?cursor='+encodeURIComponent(cursor):''));}
  receipts(id:string,cursor?:string) {return this.request<{items:{id:string;method:string;status:string;amountPaise:number;recordedAt:string}[];nextCursor:string|null}>(
    this.path(id)+'/payments'+(cursor?'?cursor='+encodeURIComponent(cursor):''));}
  financialReviews(id:string,kind:'invoice'|'credit',cursor?:string){return this.request<{items:SavedFinancialReview[];nextCursor:string|null}>(this.path(id)+'/'+kind+'-review'+(cursor?'?cursor='+encodeURIComponent(cursor):''));}
  checkBooksReview(id:string,reviewId:string,expectedRevision:number){return this.request<BooksReviewCheck>(this.path(id)+'/books-review-check','POST',{reviewId,expectedRevision});}
  plan(id:string) {return this.request<{plan:CommercialPlan|null}>(this.path(id)+'/schedule');}
  change<T>(id:string,route:string,method:'POST'|'PATCH',body:unknown,key:string) {
    return this.request<T>(this.path(id)+'/'+route,method,body,key);
  }
}
