import type { CanonicalRequestStatus } from '../agreements/canonicalRequestClient';
import { loadWorkspaceDetailGroups } from './authorProjectWorkspaceClient';
import type { WorkspaceAgreement, WorkspaceProject, WorkspaceRoyaltyStatement, ProductionIsbnRecord } from './authorProjectWorkspaceClient';
import type { PaymentAcknowledgmentPdfRecord, PublishedRoyaltyPdfRow } from '../../lib/accountDocumentPdf';

export type DocumentKind='invoice'|'agreement'|'isbn'|'payment'|'royalty';
export type DocumentFilter='all'|DocumentKind;
export const DOCUMENT_FILTERS:Record<DocumentFilter,string>={all:'All documents',invoice:'GST invoices',agreement:'Agreements',isbn:'ISBN documents',payment:'Invoices & receipts',royalty:'Royalty statements'};
export type AccountDocument =
 | {kind:'agreement';id:string;agreementId:string;title:string;detail:string;canonical:boolean}
 | {kind:'isbn'|'invoice';id:string;projectId:string;fileId:string;fileName:string;title:string;detail:string}
 | {kind:'payment';id:string;agreementId:string;recordId:string;title:string;detail:string}
 | {kind:'royalty';id:string;statementId:string;projectId:string;bookTitle:string;title:string;detail:string};

type RoyaltySource = WorkspaceRoyaltyStatement & {publishedAt?:string;authorId?:string;paperbackQty?:number;ebookQty?:number};
type WorkspacePage = {authorId:string;author?:{name?:string};projects:WorkspaceProject[];agreements:WorkspaceAgreement[];royalties:RoyaltySource[];projectCursor?:string|null};
type FinancialPage = {items:PaymentAcknowledgmentPdfRecord[];nextCursor:string|null};
type AgreementArchive = {agreement?:{agreementId:string;executed:boolean;pdfAvailable:boolean;approvedRevision:number;progress?:{executionVerified:boolean}}};
export type DocumentLibraryResult={rows:AccountDocument[];issues:DocumentKind[]};
export function matchesDocument(query:string,...fields:unknown[]){
 const search=fields.filter(value=>typeof value==='string').join(' ').normalize('NFC').toLowerCase();
 return query.normalize('NFC').toLowerCase().trim().split(/\s+/).every(word=>search.includes(word));
}
const ID=/^[\w-]{1,128}$/;
const safeId=(value:unknown):value is string=>typeof value==='string'&&ID.test(value);
const money=(amount:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(amount/100);
const text=(value:unknown)=>typeof value==='string'?value:'';
const validAmount=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value);
const statusValid=(status:unknown)=>['recorded','verified','refunded','reversed'].includes(String(status));
const cleanLabel=(value:unknown)=>text(value).replace(/_/g,' ');

export function verifiedAgreementDocuments(requests:readonly CanonicalRequestStatus[]):AccountDocument[]{
 const rows=new Map<string,AccountDocument>();
 for(const row of requests)if(safeId(row.agreementId)&&row.status==='completed'&&row.progress?.executionVerified===true)rows.set(row.agreementId,{kind:'agreement',id:'agreement:'+row.agreementId,agreementId:row.agreementId,title:'Publishing agreement',detail:[row.bookTitle,row.planName,'Signed'].filter(Boolean).join(' · '),canonical:true});
 return [...rows.values()];
}

export function isbnDocuments(project:Pick<WorkspaceProject,'id'|'title'>,records:Record<string,ProductionIsbnRecord|undefined>):AccountDocument[]{
 if(!safeId(project.id))return [];
 return Object.entries(records).flatMap(([edition,record])=>{
  if(!record||record.status!=='isbn_received'||!safeId(record.allotmentFileId))return [];
  return [{kind:'isbn' as const,id:'isbn:'+project.id+':'+edition,projectId:project.id,fileId:record.allotmentFileId,fileName:record.allotmentFileName||'ISBN-Allotment-Letter.pdf',title:'ISBN allotment letter',detail:[project.title,record.format,record.language,record.isbnNumber?'ISBN '+record.isbnNumber:'',record.allotmentUploadedAt?.slice(0,10)].filter(Boolean).join(' · ')}];
 });
}

export function isPaymentAcknowledgment(record:unknown,agreementId:string,recordId?:string):record is PaymentAcknowledgmentPdfRecord{
 if(!record||typeof record!=='object')return false;
 const r=record as PaymentAcknowledgmentPdfRecord;
 return safeId(r.id)&&(!recordId||r.id===recordId)&&r.agreementId===agreementId&&r.kind==='payment_acknowledgment'&&r.isTaxDocument===false&&validAmount(r.amountPaise)&&r.amountPaise>=0&&typeof r.recordedAt==='string'&&Number.isFinite(Date.parse(r.recordedAt))&&typeof r.method==='string'&&statusValid(r.status)&&(!r.correction||(safeId(r.correction.id)&&validAmount(r.correction.amountPaise)&&r.correction.amountPaise===r.amountPaise&&typeof r.correction.recordedAt==='string'&&Number.isFinite(Date.parse(r.correction.recordedAt))));
}

export function publishedRoyaltyPdfRow(row:RoyaltySource,bookTitle:string):PublishedRoyaltyPdfRow|null{
 if(!safeId(row.id)||!safeId(row.projectId)||row.publishedToAuthor!==true||!validAmount(row.amount)||!validAmount(row.units)||!['Pending','Processing','Paid'].includes(row.status)||typeof row.period!=='string'||typeof row.channel!=='string')return null;
 return {bookTitle:bookTitle||row.title||'Book',period:row.period,channel:row.channel,units:row.units,amount:row.amount,status:row.status,
   ...(row.status==='Paid' && typeof row.paymentDate==='string' && /^\d{4}-\d{2}-\d{2}$/.test(row.paymentDate)?{paymentDate:row.paymentDate}:{}),
   ...(row.status==='Paid' && typeof row.utrReference==='string' && row.utrReference.length<=120?{utrReference:row.utrReference}:{}),
   ...(validAmount(row.paperbackQty)?{paperbackQty:row.paperbackQty}:{}),...(validAmount(row.ebookQty)?{ebookQty:row.ebookQty}:{})};
}

async function read<T>(origin:string,path:string,token:string,signal?:AbortSignal):Promise<T>{
 if(!token)throw new Error('Sign in to view documents.');
 const response=await fetch(origin.replace(/\/+$/,'')+path,{headers:{Accept:'application/json',Authorization:'Bearer '+token},credentials:'omit',cache:'no-store',redirect:'error',signal});
 if(!response.ok)throw new Error('Document records unavailable.');
 return await response.json() as T;
}
const requestPath=(id:string)=>{if(!safeId(id))throw Error('Invalid agreement reference.');return '/api/v1/publishing-requests/'+encodeURIComponent(id);};
export async function readVerifiedAgreementArchive(origin:string,token:string,id:string):Promise<number>{
 const result=await read<AgreementArchive>(origin,requestPath(id)+'/agreement-review',token);
 const row=result.agreement;
 if(row?.agreementId!==id||row.executed!==true||row.progress?.executionVerified!==true||row.pdfAvailable!==true||!Number.isInteger(row.approvedRevision)||row.approvedRevision<1)throw new Error('Verified PDF archive is not available. View the signed agreement for details.');
 return row.approvedRevision;
}
export async function readPaymentAcknowledgment(origin:string,token:string,agreementId:string,id:string):Promise<PaymentAcknowledgmentPdfRecord>{
 if(!safeId(id))throw Error('Invalid payment reference.');
 const record=await read<unknown>(origin,requestPath(agreementId)+'/financial-records/'+encodeURIComponent(id),token);
 if(!isPaymentAcknowledgment(record,agreementId,id))throw Error('Payment record unavailable.');
 return record;
}
async function workspacePage(origin:string,token:string,signal?:AbortSignal,cursor?:string):Promise<WorkspacePage>{
 const page=await read<WorkspacePage>(origin,'/api/v1/author-portal/workspace'+(cursor?'?cursor='+encodeURIComponent(cursor):''),token,signal);
 if(!page||!safeId(page.authorId)||!Array.isArray(page.projects)||!Array.isArray(page.agreements)||!Array.isArray(page.royalties))throw Error('Publishing records unavailable.');
 return page;
}

export async function readPublishedRoyalty(origin:string,token:string,statementId:string,projectId:string,bookTitle:string){
 const page=await workspacePage(origin,token);
 // The workspace endpoint supplies the complete authorized published royalty history.
 const row=page.royalties.find(item=>item.id===statementId&&item.projectId===projectId&&(!item.authorId||item.authorId===page.authorId));
 const pdfRow=row?publishedRoyaltyPdfRow(row,page.projects.find(project=>project.id===projectId)?.title||row.title||bookTitle):null;
 if(!pdfRow)throw Error('Published statement unavailable.');
 return {author:text(page.author?.name)||'Author',row:pdfRow};
}

/** Uses only UID-scoped read APIs. No write, payment or identity operation. */
export async function loadAccountDocuments(origin:string,token:string,requests:readonly CanonicalRequestStatus[],includeAuthor:boolean,signal:AbortSignal):Promise<DocumentLibraryResult>{
 const rows=new Map<string,AccountDocument>();
 const issues=new Set<DocumentKind>();
 const canonical=verifiedAgreementDocuments(requests).filter((item):item is Extract<AccountDocument,{kind:'agreement'}>=>item.kind==='agreement');
 const projects=new Map<string,WorkspaceProject>();
 if(includeAuthor){
  try{
   let cursor:string|undefined;
   const seen=new Set<string>();
   for(let pageIndex=0;pageIndex<10;pageIndex++){
    const page=await workspacePage(origin,token,signal,cursor);
    for(const project of page.projects)if(safeId(project.id)){
     if(project.authorId && project.authorId!==page.authorId){issues.add('invoice');issues.add('isbn');continue;}
     projects.set(project.id,project);
    }
    if(pageIndex===0){
     const canonicalIds=new Set(canonical.map(item=>item.agreementId));
     for(const ag of page.agreements)if(safeId(ag.id)&&ag.status==='signed_and_executed'&&!canonicalIds.has(ag.id))rows.set('agreement:'+ag.id,{kind:'agreement',id:'agreement:'+ag.id,agreementId:ag.id,title:'Publishing agreement',detail:[ag.snapshot?.title,ag.snapshot?.plan,'Executed record'].filter(Boolean).join(' · '),canonical:false});
     for(const item of page.royalties){
      if(item.authorId && item.authorId!==page.authorId){issues.add('royalty');continue;}
      const pdf=publishedRoyaltyPdfRow(item,projects.get(item.projectId)?.title||item.title||'');
      if(pdf)rows.set('royalty:'+item.id,{kind:'royalty',id:'royalty:'+item.id,statementId:item.id,projectId:item.projectId,bookTitle:pdf.bookTitle,title:'Royalty statement',detail:[pdf.bookTitle,pdf.period,pdf.channel,pdf.units+' copies',money(pdf.amount),pdf.status,item.publishedAt?.slice(0,10)].filter(Boolean).join(' · ')});
     }
    }
    if(!page.projectCursor)break;
    if(!safeId(page.projectCursor)||seen.has(page.projectCursor)||pageIndex===9){issues.add('isbn');issues.add('invoice');break;}
    seen.add(page.projectCursor);cursor=page.projectCursor;
   }
  }catch{issues.add('agreement');issues.add('isbn');issues.add('invoice');issues.add('royalty');}
 }
 const tasks:Array<()=>Promise<void>>=[];
 for(const project of projects.values())tasks.push(async()=>{
  try{
   const data=await read<{isbnByEdition?:Record<string,ProductionIsbnRecord|undefined>}>(origin,'/api/v1/publishing-projects/'+encodeURIComponent(project.id)+'/production',token,signal);
   if(!data||typeof data!=='object')throw Error('Production unavailable.');
   for(const item of isbnDocuments(project,data.isbnByEdition??{}))rows.set(item.id,item);
  }catch{issues.add('isbn');}
 });
 for(const project of projects.values()){
  if(project.isInternalTestRecord || project.excludeFromCommercialReporting || project.publishedDemo ||
     project.plan?.isInternalTestPlan || project.plan?.source==='razorpay_test')continue;
  tasks.push(async()=>{
   try{
    const result=await loadWorkspaceDetailGroups({apiOrigin:origin,token,signal,projectId:project.id,groups:['documents'],includeGstInvoices:true});
    if(result.invoiceError){issues.add('invoice');return;}
    for(const file of result.gstInvoices??[]){
     const id='invoice:'+project.id+':'+file.id;
     rows.set(id,{kind:'invoice',id,projectId:project.id,fileId:file.id,fileName:file.name,
      title:'GST invoice',detail:[project.title,file.name].filter(Boolean).join(' · ')});
    }
   }catch{issues.add('invoice');}
  });
 }
 for(const agreement of canonical)tasks.push(async()=>{
  try{
   let cursor:string|undefined;
   const seen=new Set<string>();
   for(let pageIndex=0;pageIndex<10;pageIndex++){
    const data=await read<FinancialPage>(origin,requestPath(agreement.agreementId)+'/financial-records'+(cursor?'?cursor='+encodeURIComponent(cursor):''),token,signal);
    if(!Array.isArray(data?.items))throw Error('Payment records unavailable.');
    for(const record of data.items){
     if(!isPaymentAcknowledgment(record,agreement.agreementId)){issues.add('payment');continue;}
     const id='payment:'+agreement.agreementId+':'+record.id;
     rows.set(id,{kind:'payment',id,agreementId:agreement.agreementId,recordId:record.id,title:'Payment acknowledgment',detail:[agreement.detail,money(record.amountPaise),cleanLabel(record.method),cleanLabel(record.status),record.recordedAt.slice(0,10),'Non-tax record'].join(' · ')});
    }
    if(!data.nextCursor)break;
    if(typeof data.nextCursor!=='string'||data.nextCursor.length>1024||seen.has(data.nextCursor)||pageIndex===9){issues.add('payment');break;}
    seen.add(data.nextCursor);cursor=data.nextCursor;
   }
  }catch{issues.add('payment');}
 });
 // Bound concurrent reads, including multi-project authors. Stop when unmounted.
 for(let index=0;index<tasks.length&&!signal.aborted;index+=4)await Promise.all(tasks.slice(index,index+4).map(task=>task()));
 return {rows:[...rows.values()],issues:[...issues]};
}

/** Summarize only the published ledger for one authorized book, in integer paise. */
export function bookRoyaltySummary(rows: readonly RoyaltySource[], authorId: string, projectId: string) {
  if (!authorId || !projectId) return null;
  const seen = new Set<string>();
  let units = 0, paid = 0, pending = 0;
  for (const row of rows) {
    if (row.authorId !== authorId || row.projectId !== projectId || row.publishedToAuthor !== true) continue;
    // Never present partial or double-counted figures as a total.
    if (!publishedRoyaltyPdfRow(row, '') || seen.has(row.id)) return null;
    seen.add(row.id);
    units += row.units;
    if (row.status === 'Paid') paid += row.amount;
    else pending += row.amount;
    if (![units, paid, pending].every(Number.isSafeInteger)) return null;
  }
  return seen.size ? { units, paid, pending } : null;
}
