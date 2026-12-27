import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {settleBooksInvoice,type CreateZohoBooksInvoiceInput} from '../../server/zoho-books/client';
import {loadZohoBooksConfig} from '../../server/zoho-books/config';
import type {PaymentLedger} from '../../server/zoho-payments/ledger';
const config=loadZohoBooksConfig({ZOHO_BOOKS_ORG_ID:'fixture-org',ZOHO_BOOKS_ACCESS_TOKEN:'fixture-token',ZOHO_BOOKS_DOMAIN:'IN'});
const input:CreateZohoBooksInvoiceInput={referenceNumber:'order-fixture',customer:{name:'Test Author',email:'author@example.test'},lineItems:[{name:'Orbit',rate:100,quantity:1}],paymentId:'payment-demo',paidAmount:118};
function fakeLedger(){
 const steps=new Map<string,{complete:boolean;value?:unknown}>();
 return {effect:async<T>(_id:string,key:string,perform:()=>Promise<T>,lookup?:()=>Promise<T|null>)=>{
   const prior=steps.get(key);
   if(prior?.complete)return prior.value as T;
   if(!prior)steps.set(key,{complete:false});
   const result=prior?await lookup?.():await perform();
   if(result==null)throw Error('External outcome requires reconciliation');
   steps.set(key,{complete:true,value:result});return result;
 }} as unknown as PaymentLedger;
}
function mockProvider(options:{foreign?:boolean;lost?:boolean;ambiguous?:boolean;lookupFailure?:boolean}={}){
 let invoice:Record<string,unknown>|null=options.foreign?{invoice_id:'invoice-demo',invoice_number:'INV-1',customer_id:'other-contact',reference_number:input.referenceNumber,total:118,balance:118,currency_code:'INR',status:'draft'}:null;
 let receipt:Record<string,unknown>[]=[];
 const writes={contacts:0,invoices:0,send:0,payments:0};
 const contact={contact_id:'contact-demo',contact_name:'Test Author',email:'author@example.test',status:'active'};
 const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
 vi.stubGlobal('fetch',vi.fn(async (raw:string|URL,init?:RequestInit)=>{
  const url=new URL(String(raw)),path=url.pathname.replace('/books/v3/',''),method=init?.method||'GET';
  expect(url.hostname).toBe('www.zohoapis.in');
  expect(url.searchParams.get('organization_id')).toBe('fixture-org');
  if(path==='contacts'&&method==='GET')return options.lookupFailure?response({code:1},502):response({contacts:options.ambiguous?[contact,{...contact,contact_id:'second'}]:[contact],page_context:{has_more_page:false}});
  if(path==='contacts'&&method==='POST'){writes.contacts++;throw Error('unexpected contact write')}
  if(path==='invoices'&&method==='GET')return response({invoices:invoice?[invoice]:[],page_context:{has_more_page:false}});
  if(path==='invoices'&&method==='POST'){
   writes.invoices++;const body=JSON.parse(String(init?.body));
   expect(body.customer_id).toBe('contact-demo');
   invoice={invoice_id:'invoice-demo',invoice_number:'INV-1',customer_id:body.customer_id,reference_number:body.reference_number,total:118,balance:118,currency_code:'INR',status:'draft'};
   if(options.lost)throw Error('response lost');
   return response({invoice});
  }
  if(path==='invoices/invoice-demo'&&method==='GET')return response({invoice});
  if(path==='invoices/invoice-demo/status/sent'&&method==='POST'){writes.send++;invoice!.status='sent';return response({code:0});}
  if(path==='invoices/invoice-demo/payments'&&method==='GET')return response({payments:receipt});
  if(path==='customerpayments'&&method==='POST'){writes.payments++;const body=JSON.parse(String(init?.body));receipt=[{reference_number:body.reference_number,amount:body.amount}];invoice!.balance=0;invoice!.status='paid';return response({code:0});}
  throw Error('Unexpected fixture request: '+method+' '+path);
 }));
 return writes;
}
beforeEach(()=>{vi.stubEnv('ASTRALINK_ENABLE_SANDBOX_BOOKS_WRITES','true');vi.stubEnv('ASTRALINK_SANDBOX_BOOKS_ORG_ID','fixture-org');});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
describe('Durable accounting settlement, simulated provider only',()=>{
 it('denies accounting writes to an unapproved organization before any provider request',async()=>{
  const writes=mockProvider();vi.stubEnv('ASTRALINK_SANDBOX_BOOKS_ORG_ID','other-org');
  await expect(settleBooksInvoice(config,input,fakeLedger())).rejects.toThrow('explicit isolated organization approval');
  expect(writes).toEqual({contacts:0,invoices:0,send:0,payments:0});expect(fetch).not.toHaveBeenCalled();
 });
 it('recovers a lost invoice create response without a second invoice, send or receipt',async()=>{
  const writes=mockProvider({lost:true}),ledger=fakeLedger();
  await expect(settleBooksInvoice(config,input,ledger)).rejects.toThrow('response lost');
  expect((await settleBooksInvoice(config,input,ledger)).status).toBe('paid');
  expect((await settleBooksInvoice(config,input,ledger)).status).toBe('paid');
  expect(writes).toEqual({contacts:0,invoices:1,send:1,payments:1});
 });
 it('never sends or settles a recovered invoice for another contact',async()=>{
  const writes=mockProvider({foreign:true});
  await expect(settleBooksInvoice(config,input,fakeLedger())).rejects.toThrow('differs');
  expect(writes).toEqual({contacts:0,invoices:0,send:0,payments:0});
 });
 it('stops on ambiguous contact or failed contact lookup rather than creating duplicates',async()=>{
  for(const options of [{ambiguous:true},{lookupFailure:true}]){
   const writes=mockProvider(options);
   await expect(settleBooksInvoice(config,input,fakeLedger())).rejects.toThrow();
   expect(writes).toEqual({contacts:0,invoices:0,send:0,payments:0});
  }
 });
});
