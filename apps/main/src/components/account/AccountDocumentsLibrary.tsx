import {useEffect,useMemo,useState} from 'react';
import type {User} from 'firebase/auth';
import {Download,FileCheck2,FileText,Receipt,Wallet,ExternalLink} from 'lucide-react';
import type {CanonicalRequestStatus} from '../../features/agreements/canonicalRequestClient';
import {matchesDocument,DOCUMENT_FILTERS,verifiedAgreementDocuments,loadAccountDocuments,readVerifiedAgreementArchive,readPaymentAcknowledgment,readPublishedRoyalty,type AccountDocument,type DocumentFilter,type DocumentLibraryResult} from '../../features/account/accountDocumentsClient';
import {downloadSignedAgreementPdf,downloadProjectApprovedFile} from '../../features/account/authorProjectWorkspaceClient';
import {downloadPaymentAcknowledgmentPdf,downloadPublishedRoyaltyStatement} from '../../lib/accountDocumentPdf';
import {publishingSectionHref} from '../../lib/unifiedAccountRoutes';
import {AccountDocumentRow} from '../common/AccountDocumentRow';
import {AstralinkLoader,AstralinkBusyIcon} from '../common/AstralinkLoader';

const buttonClass='inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#E2E6EC] bg-white px-3 py-2 text-xs font-semibold text-[#0A2A66] hover:border-[#0A2A66] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[#0A2A66]';
const emptyResult:DocumentLibraryResult={rows:[],issues:[]};
const labels={invoice:'GST invoices',agreement:'agreements',isbn:'ISBN letters',payment:'payment records',royalty:'royalty statements'};

export function AccountDocumentsLibrary({search="",onSearch,user,apiOrigin,portalHref,filter,onFilter,requests,agreementState,onRetryAgreements,isActivatedAuthor}:{search?:string;onSearch?:(value:string)=>void;user:User;apiOrigin:string|null;portalHref:string;filter:DocumentFilter;onFilter:(filter:DocumentFilter)=>void;requests:CanonicalRequestStatus[];agreementState:'loading'|'ready'|'unavailable';onRetryAgreements:()=>void;isActivatedAuthor:boolean}){
 const canonical=useMemo(()=>verifiedAgreementDocuments(requests),[requests]);
 const hasPublishing=isActivatedAuthor||canonical.length>0;
 const [data,setData]=useState<DocumentLibraryResult>(emptyResult);
 const [loading,setLoading]=useState(hasPublishing&&Boolean(apiOrigin));
 const [retry,setRetry]=useState(0);
 const [busy,setBusy]=useState('');
 const [notice,setNotice]=useState('');
 // A verified signed status change, user change or explicit retry refreshes connected rows.
 const requestsKey=JSON.stringify(requests.filter(row=>row.status==='completed'&&row.progress?.executionVerified===true));
 useEffect(()=>{
  setData(emptyResult);setNotice('');
  if(!hasPublishing||!apiOrigin){setLoading(false);return;}
  const controller=new AbortController();
  setLoading(true);
  const scopedRequests=JSON.parse(requestsKey) as CanonicalRequestStatus[];
  void user.getIdToken().then(token=>loadAccountDocuments(apiOrigin,token,scopedRequests,isActivatedAuthor,controller.signal)).then(result=>{if(!controller.signal.aborted)setData(result);}).catch(()=>{if(!controller.signal.aborted)setData({rows:[],issues:['invoice','agreement','isbn','payment','royalty']});}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[apiOrigin,user,requestsKey,isActivatedAuthor,hasPublishing,retry]);
 const rows=[...canonical,...data.rows.filter(item=>!canonical.some(ag=>ag.id===item.id))];
 const includesKind=(kind:AccountDocument['kind'])=>filter==='all'||filter===kind||(filter==='payment'&&kind==='invoice');
 const visible=rows.filter(item=>includesKind(item.kind)&&matchesDocument(search,item.title,item.detail));
 const relevantIssues=data.issues.filter(includesKind);
 const pending=loading||(filter!=='invoice'&&agreementState==='loading');
 const failed=(filter!=='invoice'&&agreementState==='unavailable')||relevantIssues.length>0||(hasPublishing&&!apiOrigin);
 async function download(item:AccountDocument){
  if(!apiOrigin||busy)return;
  setBusy(item.id);setNotice('');
  try{
   const token=await user.getIdToken();
   if(item.kind==='agreement'&&item.canonical){const revision=await readVerifiedAgreementArchive(apiOrigin,token,item.agreementId);await downloadSignedAgreementPdf(apiOrigin,token,item.agreementId,revision);}
   else if(item.kind==='isbn'||item.kind==='invoice')await downloadProjectApprovedFile(apiOrigin,token,item.projectId,item.fileId,item.fileName);
   else if(item.kind==='payment'){const record=await readPaymentAcknowledgment(apiOrigin,token,item.agreementId,item.recordId);await downloadPaymentAcknowledgmentPdf(record,item.agreementId,item.recordId);}
   else if(item.kind==='royalty'){const statement=await readPublishedRoyalty(apiOrigin,token,item.statementId,item.projectId,item.bookTitle);await downloadPublishedRoyaltyStatement(statement.author,statement.row.period,[statement.row],{money:value=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(value/100),period:value=>value,channel:value=>value});}
  }catch{setNotice('Unable to download the current record. Refresh or open the related publishing section.');}
  finally{setBusy('');}
 }
 return <section aria-labelledby="account-documents-title" className="space-y-4">
  <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
   <div><h2 id="account-documents-title" className="text-[22px] font-semibold tracking-[-0.02em] text-[#111827]">Documents</h2></div>
   <label className="text-xs font-medium text-[#6B7280]"><span className="sr-only">Filter documents</span><select value={filter} onChange={event=>onFilter(event.target.value as DocumentFilter)} className="min-h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm text-[#111827]">{Object.entries(DOCUMENT_FILTERS).filter(([key])=>key!=='invoice'||isActivatedAuthor).map(([key,label])=><option key={key} value={key}>{key==='payment' && !isActivatedAuthor ? 'Payment records' : label}</option>)}</select></label>
  </div>
  {notice&&<p role="alert" className="rounded-xl border border-[#E5E7EB] bg-white p-3 text-sm text-[#AD5528]">{notice}</p>}
  {onSearch&&<input type="search" aria-label="Search documents" placeholder="Search documents" value={search} onChange={event=>onSearch(event.target.value)} className="min-h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3.5 text-sm text-[#111827]"/>}
  {filter!=='invoice'&&agreementState==='unavailable'&&<div role="status" className="flex flex-wrap items-center justify-between gap-2 text-sm text-[#6B7280]"><span>Could not refresh your agreements.</span><button type="button" className={buttonClass} onClick={onRetryAgreements}>Try again</button></div>}
  {hasPublishing&&(!apiOrigin||relevantIssues.length>0)&&<div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-white p-3 text-sm text-[#6B7280]"><span>Some {relevantIssues.length?relevantIssues.map(kind=>labels[kind]).join(', '):'records'} could not be loaded.</span><button type="button" className={buttonClass} onClick={()=>setRetry(value=>value+1)}>Refresh</button></div>}
  {includesKind('invoice') && relevantIssues.includes('invoice') && <a className={buttonClass} href={publishingSectionHref(portalHref,'payments')}>
    View shared GST invoices in Payments <ExternalLink size={13} aria-hidden="true"/>
  </a>}
  {pending&&<AstralinkLoader label="Loading documents…" />}
  {visible.length>0&&<ul className="divide-y divide-[#F3F4F6] overflow-hidden rounded-xl border border-[#E5E7EB] bg-white">
   {visible.map(item=>{
    const href=publishingSectionHref(portalHref,item.kind==='agreement'?(item.canonical?'agreements':'documents'):(item.kind==='payment'||item.kind==='invoice')?'payments':item.kind==='royalty'?'royalties':'documents');
    const Icon=item.kind==='agreement'?FileCheck2:item.kind==='payment'?Receipt:item.kind==='royalty'?Wallet:FileText;
    return <AccountDocumentRow key={item.id} icon={<Icon size={18}/>} title={item.title} detail={item.detail} actions={<>
      {(item.kind!=='agreement'||item.canonical)&&apiOrigin&&<button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={()=>void download(item)}>{busy===item.id?<AstralinkBusyIcon/>:<Download size={14} aria-hidden="true"/>} Download PDF</button>}
      <a className={buttonClass} href={href}>{item.kind==='agreement'?'View agreement':(item.kind==='payment'||item.kind==='invoice')?'View payments':item.kind==='royalty'?'View royalties':'View record'} <ExternalLink size={13} aria-hidden="true"/></a>
    </>}/>;
   })}
  </ul>}
  {!pending&&!failed&&!visible.length&&<div className="rounded-xl border border-[#E5E7EB] bg-white py-10 text-center"><FileText size={26} className="mx-auto text-[#9CA3AF]" aria-hidden="true"/><p className="mt-2.5 text-sm font-semibold text-[#111827]">{search.trim()?'No matching documents':'No documents yet'}</p><p className="mt-1 text-xs text-[#6B7280]">{search.trim()?'Try a different search.':'Documents will appear here once ready.'}</p></div>}
  {hasPublishing&&filter!=='invoice'&&<a className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-[#4B5563] hover:text-[#0A2A66] hover:underline" href={publishingSectionHref(portalHref,'documents')}>Additional publishing records <ExternalLink size={14} aria-hidden="true"/></a>}
 </section>;
}
