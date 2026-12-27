import {BackendHttpError} from '../foundation/auth.mjs';
const unavailable=()=>new BackendHttpError(503,'BOOKS_READ_UNAVAILABLE','Approved Zoho Books read access is unavailable.');
const mismatch=()=>new BackendHttpError(409,'BOOKS_READ_MISMATCH','Zoho Books invoice does not match the requested mapping.');
const id=v=>typeof v==='string'&&/^[0-9]{4,30}$/.test(v);
const localId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const token=v=>typeof v==='string'&&v.length<=4096&&/^[!-~]+$/.test(v);
const fields=['invoice_id','customer_id','reference_number','currency_code','status','is_inclusive_tax','total','tax_total','balance','payment_made','credits_applied','tax_amount_withheld','write_off_amount'];
// Disabled unless a separately approved, live read-only organization and a
// trusted token supplier are provided. This factory is deliberately not wired
// into staging startup. Never reuse payment credentials or send write requests.
export function createZohoBooksReadAdapter({confirmed=false,organizationId,environment,getAccessToken,fetcher=fetch}={}){
 if(confirmed!==true||environment!=='live'||!id(organizationId)||typeof getAccessToken!=='function')return {configured:false};
 return {configured:true,async getInvoiceEvidence(input){
   if(!input||input.organizationId!==organizationId||!id(input.invoiceId)||!id(input.customerId)||!localId(input.projectId)||!localId(input.authorId))throw mismatch();
   let data;
   try{
     const accessToken=await getAccessToken();
     if(!token(accessToken))throw unavailable();
     const url=new URL('https://www.zohoapis.in/books/v3/invoices/'+input.invoiceId);
     url.searchParams.set('organization_id',organizationId);
     const response=await fetcher(url.toString(),{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{Accept:'application/json',Authorization:'Zoho-oauthtoken '+accessToken},signal:AbortSignal.timeout(10000)});
     if(!response.ok)throw unavailable();
     data=await response.json();
   }catch{throw unavailable();}
   const invoice=data?.invoice;
   if(data?.code!==0||!invoice||invoice.invoice_id!==input.invoiceId||invoice.customer_id!==input.customerId||
      invoice.currency_code!=='INR'||(invoice.organization_id!=null&&invoice.organization_id!==organizationId))throw mismatch();
   // Do not synthesize absent monetary fields or zero balances. The strict
   // invoice verifier rejects incomplete evidence; real provider acceptance
   // must establish the field contract before enabling any production use.
   const projection=Object.fromEntries(fields.filter(key=>Object.hasOwn(invoice,key)).map(key=>[key,invoice[key]]));
   return {provider:'zoho_books',environment:'live',organizationId,projectId:input.projectId,authorId:input.authorId,invoice:projection};
 }};
}
