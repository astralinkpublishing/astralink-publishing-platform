import {useState} from 'react';
import {Button} from '../../../design-system';
import {fetchConnectedJson} from '../../../backend/repositories';

type Format='paperback'|'hardcover'|'ebook';
type Row={id?:string;format:Format;language:string;authorCopies:number;isbn:boolean;print:boolean;publish:boolean;distribute:boolean};
type Scope={agreementRevision:string;projectRevision:number|null;includedAuthorCopies:number;royaltyTerms:string;deliverables:string[];legalText:string;editions:{id:string;format:Format;language:string}[];confirmed:boolean;alreadyHasContract:boolean};
const formats:Format[]=['paperback','hardcover','ebook'];
const flags=['isbn','print','publish','distribute'] as const;
const checks=[['editorial_review','Editorial review'],['editing','Editing'],['proofreading','Proofreading']] as const;
export default function AgreementProductionHandoff({requestId,apiBaseUrl,getBearerToken}:{requestId:string;apiBaseUrl:string|null;getBearerToken?:()=>Promise<string|null>}){
 const [data,setData]=useState<Scope|null>(null),[rows,setRows]=useState<Row[]>([]),[selectedChecks,setChecks]=useState<string[]>([]);
 const [excerpt,setExcerpt]=useState(''),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [format,setFormat]=useState<Format>('paperback'),[language,setLanguage]=useState('');
 const path='/api/v1/publishing-requests/'+encodeURIComponent(requestId)+'/production-scope';
 const total=rows.reduce((sum,row)=>sum+row.authorCopies,0);
 const run=async(save=false)=>{
  if(busy)return;setBusy(true);setError('');
  try{
   const result=await fetchConnectedJson<Scope>(apiBaseUrl?.trim().replace(/\/+$/,'')||null,getBearerToken??(async()=>null),'Publishing scope',path,save?{method:'POST',body:JSON.stringify({agreementRevision:data?.agreementRevision,projectRevision:data?.projectRevision,editions:rows,manuscriptChecks:selectedChecks,excerpt,confirmed:confirm})}:{method:'GET'});
   setData(result);
   if(!save){setRows(result.editions.map(e=>({...e,authorCopies:0,isbn:false,print:false,publish:false,distribute:false})));setExcerpt('');setConfirm(false);setChecks([]);}
  }catch(e){setError(e instanceof Error?e.message:'Unable to confirm publishing services.');}finally{setBusy(false);}
 };
 const change=(i:number,patch:Partial<Row>)=>{setRows(old=>old.map((row,j)=>i===j?{...row,...patch}:row));setConfirm(false);};
 return <div className="space-y-3 min-w-0">
  <Button size="sm" variant="secondary" loading={busy} onClick={()=>void run()}>Review publishing services</Button>
  {error&&<p role="alert" className="text-sm break-words">{error}</p>}
  {data&&(data.confirmed?<p role="status" className="text-sm font-medium">Publishing services confirmed. Author copies are linked to the agreed editions.</p>:data.alreadyHasContract?<p className="text-sm">An existing production contract requires reconciliation.</p>:<div className="rounded-lg border border-[var(--ds-border)] p-3 space-y-3 min-w-0">
   <h3 className="font-semibold">Confirm publishing services</h3>
   <p className="text-sm">Included copies: {data.includedAuthorCopies}. Royalty: {data.royaltyTerms||'Refer to signed agreement'}.</p>
   <details><summary className="cursor-pointer text-sm">Read signed terms</summary><ul className="list-disc pl-5 text-sm">{data.deliverables.map((d,i)=><li key={i}>{d}</li>)}</ul><p className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words text-sm">{data.legalText}</p></details>
   <fieldset disabled={busy} className="space-y-3 min-w-0">
    {rows.map((row,i)=><div className="border-b border-[var(--ds-border)] pb-3 space-y-2" key={row.id??i}><p className="text-sm font-medium">{row.format} · {row.language}</p><div className="flex flex-wrap gap-3">{flags.map(flag=><label className="text-sm flex items-center gap-1" key={flag}><input type="checkbox" checked={row[flag]} disabled={flag==='print'&&row.format==='ebook'} onChange={e=>change(i,{[flag]:e.target.checked,...(flag==='print'&&!e.target.checked?{authorCopies:0}:{})})}/>{flag==='isbn'?'ISBN':flag}</label>)}</div><label className="text-sm">Complimentary copies<input className="block w-full border rounded p-2 bg-transparent" type="number" min="0" max={data.includedAuthorCopies} disabled={!row.print||row.format==='ebook'} value={row.authorCopies} onChange={e=>change(i,{authorCopies:Number(e.target.value)})}/></label>{!row.id&&<Button variant="ghost" size="sm" onClick={()=>{setRows(old=>old.filter((_,j)=>i!==j));setConfirm(false);}}>Remove edition</Button>}</div>)}
    <div className="flex flex-wrap gap-2 items-end"><label className="text-sm">Format<select className="block border rounded bg-[var(--ds-surface)] p-2" value={format} onChange={e=>setFormat(e.target.value as Format)}>{formats.map(v=><option key={v}>{v}</option>)}</select></label><label className="text-sm min-w-0 flex-1">Language<input className="block w-full border rounded p-2 bg-transparent" value={language} maxLength={60} onChange={e=>setLanguage(e.target.value)}/></label><Button size="sm" variant="secondary" disabled={!language.trim()||rows.length>=30} onClick={()=>{setRows(old=>[...old,{format,language:language.trim(),authorCopies:0,isbn:false,print:false,publish:false,distribute:false}]);setLanguage('');setConfirm(false);}}>Add edition</Button></div>
    <p className="text-sm">Copies allocated: {total} of {data.includedAuthorCopies}</p>
    <div className="space-y-1"><p className="text-sm font-medium">Manuscript services</p>{checks.map(([id,label])=><label key={id} className="flex gap-2 text-sm"><input type="checkbox" checked={selectedChecks.includes(id)} onChange={e=>{setChecks(old=>e.target.checked?[...old,id]:old.filter(x=>x!==id));setConfirm(false);}}/>{label}</label>)}</div>
    <label className="block text-sm">Relevant signed clause (copy exact wording)<textarea className="block w-full rounded border bg-transparent p-2" rows={3} maxLength={4000} value={excerpt} onChange={e=>{setExcerpt(e.target.value);setConfirm(false);}}/></label>
    <label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>I reviewed the signed document and confirm that all selected services, formats and copy quantities are agreed.</label>
    <Button variant="primary" size="sm" loading={busy} disabled={!confirm||!rows.length||total!==data.includedAuthorCopies||excerpt.trim().length<20} onClick={()=>void run(true)}>Confirm services</Button>
   </fieldset><p className="text-xs text-[var(--ds-text-muted)]">This records the agreed scope only. Payment, print, publication and delivery approvals remain separate.</p>
  </div>)}
 </div>;
}
