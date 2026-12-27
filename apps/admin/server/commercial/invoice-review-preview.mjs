import {conflict,invalid} from './core.mjs';
// Arithmetic preview only. The staff member must explicitly select reviewed
// tax inputs. No classification, registration, timing or invoice is inferred.
export function previewSignedInvoice({contract,plan,input}={}){
  if(!contract||!plan||contract.executed!==true||contract.currency!=='INR'||contract.zohoEnvironment==='sandbox'||
     plan.paymentEnvironment==='sandbox'||(plan.sandboxPaidPaise??0)!==0||plan.currency!=='INR'||
     plan.projectId!==contract.projectId||plan.authorId!==contract.authorId||plan.agreementId!==contract.id||
     plan.agreementRevision!==contract.revision||plan.agreedTotalPaise!==contract.amountMinor||
     ![plan.agreedTotalPaise,plan.paidPaise,plan.outstandingPaise].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=1_000_000_000_000)||
     plan.agreedTotalPaise<=0||plan.paidPaise+plan.outstandingPaise!==plan.agreedTotalPaise||
     plan.reconciliationStatus!=='balanced')throw conflict('A matching non-sandbox signed ledger is required.');
  if(!input||Object.keys(input).some(k=>!['expectedRevision','taxableInputPaise','rateBps','mode','supply','classification'].includes(k))||
     !Number.isSafeInteger(input.expectedRevision)||input.expectedRevision!==plan.revision||
     !Number.isSafeInteger(input.taxableInputPaise)||input.taxableInputPaise<=0||input.taxableInputPaise>1_000_000_000_000||
     !Number.isSafeInteger(input.rateBps)||input.rateBps<0||input.rateBps>10000||
     !['inclusive','exclusive'].includes(input.mode)||!['intra','inter'].includes(input.supply)||
     typeof input.classification!=='string'||!/^\d{4,8}$/.test(input.classification))throw invalid('Enter the reviewed tax inputs and current ledger revision.');
  const base=BigInt(input.taxableInputPaise),rate=BigInt(input.rateBps);
  const denominator=BigInt(input.mode==='inclusive'?10000+input.rateBps:10000);
  const tax=Number((base*rate+denominator/2n)/denominator);
  const taxablePaise=input.mode==='inclusive'?input.taxableInputPaise-tax:input.taxableInputPaise;
  const totalPaise=taxablePaise+tax;
  if(totalPaise!==contract.amountMinor)throw conflict('The tax-inclusive payable amount must equal the signed agreement. Do not add GST without an authorized amendment.');
  const cgstPaise=input.supply==='intra'?Math.ceil(tax/2):0;
  return {status:'review_only',currency:'INR',projectId:plan.projectId,agreementId:contract.id,agreementRevision:contract.revision,
    planRevision:plan.revision,classification:input.classification,mode:input.mode,supply:input.supply,rateBps:input.rateBps,
    taxablePaise,cgstPaise,sgstPaise:input.supply==='intra'?tax-cgstPaise:0,igstPaise:input.supply==='inter'?tax:0,
    totalPaise,paidPaise:plan.paidPaise,outstandingPaise:plan.outstandingPaise,canIssue:false};
}
