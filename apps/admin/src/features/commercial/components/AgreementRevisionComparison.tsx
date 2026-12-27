import {useMemo,useState} from 'react';
import {Select} from '../../../design-system';
import type {PublishingRequestDocumentV1} from '../../../backend/contracts';
import {comparisonVersions,commercialComparison,legalLineDiff,type DiffRow} from './agreementRevisionComparison';
export default function AgreementRevisionComparison({request}:{request:PublishingRequestDocumentV1}){
 const versions=useMemo(()=>comparisonVersions(request),[request]);
 const previous=versions.find(v=>v.id!=='current'&&v.legalSource==='approved'&&v.digest!==versions[0].digest)??versions[1];
 const [leftId,setLeftId]=useState(previous?.id??'current');
 const [rightId,setRightId]=useState('current');
 const [mode,setMode]=useState<'split'|'redline'>('split');
 const [changesOnly,setChangesOnly]=useState(true);
 const left=versions.find(v=>v.id===leftId)??previous??versions[0],right=versions.find(v=>v.id===rightId)??versions[0];
 const diff=useMemo(()=>left.legalText===null||right.legalText===null?null:legalLineDiff(left.legalText,right.legalText),[left.legalText,right.legalText]);
 const commercial=useMemo(()=>commercialComparison(left,right),[left,right]);
 const options=versions.map(v=>({value:v.id,label:v.label}));
 const counts={added:diff?.rows.filter(r=>r.kind==='added').length??0,removed:diff?.rows.filter(r=>r.kind==='removed').length??0};
 const renderLine=(row:DiffRow,i:number)=><div key={i} className={'whitespace-pre-wrap break-words min-h-5 px-2 py-0.5 text-sm '+(row.kind==='added'?'bg-[var(--ds-success-bg)] text-[var(--ds-success-text)]':row.kind==='removed'?'bg-[var(--ds-danger-bg)] text-[var(--ds-danger-text)] line-through':'text-[var(--ds-text)]')}><span aria-label={row.kind==='same'?'Unchanged':row.kind==='added'?'Added':'Removed'} className="font-mono mr-2">{row.kind==='added'?'+':row.kind==='removed'?'−':' '}</span>{row.text||' '}</div>;
 return <section className="min-w-0 max-w-full space-y-4 rounded-lg border border-[var(--ds-border)] p-3 sm:p-4" aria-label="Agreement revision comparison">
   <header><h4 className="font-semibold">Compare revisions</h4><p className="text-xs text-[var(--ds-text-muted)]">Read-only comparison of stored records. Missing historical content is not reconstructed. Unsaved editor text is excluded.</p></header>
   {versions.length<2?<p className="text-sm">No historical revisions have been captured yet.</p>:<>
   <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
     <Select label="Earlier revision" value={left.id} onValueChange={setLeftId} options={options}/>
     <Select label="Later revision" value={right.id} onValueChange={setRightId} options={options}/>
   </div>
   <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-[var(--ds-text-muted)]">
     {[left,right].map((v,i)=><div key={i} className="min-w-0"><strong>{v.label}</strong><p className="break-words">{v.summary}</p><p>{v.at?.slice(0,10)||'Date not captured'}</p><p className="break-all font-mono">{v.digest??'No approval fingerprint'}</p></div>)}
   </div>
   {left.id===right.id&&<p role="status" className="text-sm">Choose two different versions to compare.</p>}
   <div className="flex flex-wrap items-center justify-between gap-2"><h5 className="text-sm font-semibold">Commercial changes</h5><label className="text-xs flex items-center gap-2"><input type="checkbox" checked={changesOnly} onChange={e=>setChangesOnly(e.target.checked)}/>Show changes only</label></div>
   <div className="space-y-2">{commercial.filter(row=>!changesOnly||row.state!=='same').map(row=><div key={row.label} className="rounded border border-[var(--ds-border-subtle)] p-2">
     <p className="text-xs font-semibold">{row.label} · {row.state==='unknown'?'Not captured':row.state==='changed'?'Changed':'Unchanged'}</p>
     <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1 text-sm"><div className="min-w-0 whitespace-pre-wrap break-words"><span className="block text-xs text-[var(--ds-text-muted)]">Earlier</span>{row.before??'Not captured'}</div><div className="min-w-0 whitespace-pre-wrap break-words"><span className="block text-xs text-[var(--ds-text-muted)]">Later</span>{row.after??'Not captured'}</div></div>
   </div>)}
   {changesOnly&&commercial.every(row=>row.state==='same')&&<p className="text-sm">No commercial differences.</p>}</div>
   <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ds-border-subtle)] pt-3"><h5 className="text-sm font-semibold">Legal text</h5>
     {diff&&<div className="flex gap-2 text-xs"><button type="button" aria-pressed={mode==='split'} className="underline" onClick={()=>setMode('split')}>Side by side</button><button type="button" aria-pressed={mode==='redline'} className="underline" onClick={()=>setMode('redline')}>Redline</button></div>}
   </div>
   {!diff?<p role="status" className="text-sm text-[var(--ds-text-muted)]">Legal text was not captured for {left.legalText===null&&right.legalText===null?'either selected revision':left.legalText===null?'the earlier revision':'the later revision'}. Choose two approved documents or compare with a saved working draft.</p>:<>
     <p className="text-xs text-[var(--ds-text-muted)]">{counts.added} added lines · {counts.removed} removed lines{diff.coarse?' · Large change shown as exact changed blocks':''}. Line-based comparison; not a legal interpretation.</p>
     {mode==='split'?<div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
       <div className="min-w-0 border border-[var(--ds-border)] rounded p-2"><h6 className="text-xs font-semibold mb-2">Earlier · {left.legalSource.replaceAll('_',' ')}</h6>{diff.rows.filter(r=>r.kind!=='added'&&(!changesOnly||r.kind!=='same')).map(renderLine)}</div>
       <div className="min-w-0 border border-[var(--ds-border)] rounded p-2"><h6 className="text-xs font-semibold mb-2">Later · {right.legalSource.replaceAll('_',' ')}</h6>{diff.rows.filter(r=>r.kind!=='removed'&&(!changesOnly||r.kind!=='same')).map(renderLine)}</div>
     </div>:<div className="rounded border border-[var(--ds-border)] p-2">{diff.rows.filter(r=>!changesOnly||r.kind!=='same').map(renderLine)}</div>}
     {counts.added===0&&counts.removed===0&&<p className="text-sm">No legal text differences.</p>}
   </>}
   </>}
 </section>;
}
