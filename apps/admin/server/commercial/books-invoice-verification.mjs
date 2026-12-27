import {BackendHttpError} from '../foundation/auth.mjs';
import {exactMinorUnits} from './zoho-canonical-sandbox.mjs';
const fail=()=>new BackendHttpError(409,'INVOICE_RECONCILIATION_REQUIRED','The signed tax treatment or approved invoice needs reconciliation.');
const amount=v=>Number.isSafeInteger(v)&&v>=0&&v<=1_000_000_000_000;
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
// Internal read-only verifier. The approved snapshot must come from a separately
// authorized immutable tax review, not author/browser input. No invoice creation,
// GST filing, customer payment, credit note or legal classification occurs here.
export function verifyApprovedBooksInvoice({contract,plan,approvedTax,invoice,organizationId}={}){
  if(!contract||!plan||!approvedTax||!invoice||contract.executed!==true||contract.currency!=='INR'||
     contract.zohoEnvironment==='sandbox'||plan.paymentEnvironment==='sandbox'||(plan.sandboxPaidPaise??0)!==0||
     contract.projectId!==plan.projectId||contract.authorId!==plan.authorId||contract.id!==plan.agreementId||
     contract.revision!==plan.agreementRevision||contract.amountMinor!==plan.agreedTotalPaise||
     !id(contract.zohoBooksOrganizationId)||organizationId!==contract.zohoBooksOrganizationId||
     approvedTax.agreementId!==contract.id||approvedTax.agreementRevision!==contract.revision||
     approvedTax.projectId!==plan.projectId||approvedTax.authorId!==plan.authorId||approvedTax.organizationId!==organizationId||
     !id(approvedTax.customerId)||!id(approvedTax.invoiceId)||!id(approvedTax.reference)||approvedTax.status!=='approved'||
     !['inclusive','exclusive'].includes(approvedTax.mode)||!['intra','inter'].includes(approvedTax.supply)||
     ![approvedTax.taxablePaise,approvedTax.cgstPaise,approvedTax.sgstPaise,approvedTax.igstPaise,approvedTax.totalPaise,
       plan.paidPaise,plan.outstandingPaise,plan.agreedTotalPaise].every(amount))throw fail();
  const tax=approvedTax.cgstPaise+approvedTax.sgstPaise+approvedTax.igstPaise;
  if(approvedTax.totalPaise!==approvedTax.taxablePaise+tax||approvedTax.totalPaise!==contract.amountMinor||
     plan.paidPaise+plan.outstandingPaise!==plan.agreedTotalPaise||
     (approvedTax.supply==='intra'?(approvedTax.igstPaise!==0||Math.abs(approvedTax.cgstPaise-approvedTax.sgstPaise)>1):(approvedTax.cgstPaise!==0||approvedTax.sgstPaise!==0)))throw fail();
  // Never silently add GST to a signed payable amount. A different gross total
  // requires authorized amendment/review before any payment can be accepted.
  if(invoice.invoice_id!==approvedTax.invoiceId||invoice.customer_id!==approvedTax.customerId||
     invoice.reference_number!==approvedTax.reference||invoice.currency_code!=='INR'||
     !['sent','partially_paid','paid','overdue'].includes(invoice.status)||
     invoice.is_inclusive_tax!==(approvedTax.mode==='inclusive'))throw fail();
  let remote;
  try{remote={total:exactMinorUnits(invoice.total),tax:exactMinorUnits(invoice.tax_total),balance:exactMinorUnits(invoice.balance),
    paid:exactMinorUnits(invoice.payment_made),credits:exactMinorUnits(invoice.credits_applied),withheld:exactMinorUnits(invoice.tax_amount_withheld),writeOff:exactMinorUnits(invoice.write_off_amount)};}catch{throw fail();}
  if(remote.total!==approvedTax.totalPaise||remote.tax!==tax||remote.balance!==plan.outstandingPaise||remote.paid!==plan.paidPaise||
     remote.credits!==0||remote.withheld!==0||remote.writeOff!==0||remote.paid+remote.balance!==remote.total)throw fail();
  if((remote.balance===0)!==(invoice.status==='paid'))throw fail();
  return {status:'matched',invoiceId:approvedTax.invoiceId,projectId:plan.projectId,agreementId:contract.id,
    currency:'INR',totalPaise:remote.total,taxPaise:remote.tax,paidPaise:remote.paid,outstandingPaise:remote.balance};
}
