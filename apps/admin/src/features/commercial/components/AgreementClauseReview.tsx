import {useState} from 'react';
import {Button} from '../../../design-system';
import type {AgreementClauseProposal,ClauseDecision} from '../../../backend/contracts';
export default function AgreementClauseReview({proposals,busy,onResolve}:{proposals:AgreementClauseProposal[];busy:boolean;onResolve:(decisions:ClauseDecision[])=>Promise<void>}){
 const [drafts,setDrafts]=useState<Record<string,ClauseDecision>>({});
 const pending=proposals.filter(item=>item.status==='pending');
 const valid=pending.length>0&&pending.every(item=>{
   const row=drafts[item.id];return row&&row.note.trim().length>=5&&(row.decision!=='countered'||Boolean(row.counterText?.trim()));
 });
 const update=(id:string,patch:Partial<ClauseDecision>)=>setDrafts(prev=>({...prev,[id]:{...({id,decision:'accepted',note:''} as ClauseDecision),...prev[id],...patch}}));
 return <section className="space-y-3 border-b border-[var(--ds-border-subtle)] pb-4" aria-label="Clause negotiations">
   <h4 className="text-sm font-semibold">Clause negotiations ({pending.length} pending)</h4>
   <p className="text-xs text-[var(--ds-text-muted)]">Decide every pending suggestion, then generate an unapproved redraft. A counterproposal requires fresh author review.</p>
   {proposals.map(item=><div key={item.id} className="space-y-2 rounded-lg border border-[var(--ds-border)] p-3 text-sm">
     <p className="font-medium">{item.status} · Approved revision {item.approvedRevision}</p>
     <div className="grid gap-2 sm:grid-cols-2">
       <div className="min-w-0 bg-[var(--ds-surface-subtle)] p-2 rounded"><p className="text-xs font-medium">Original</p><p className="whitespace-pre-wrap break-words">{item.originalText}</p></div>
       <div className="min-w-0 bg-[var(--ds-surface-subtle)] p-2 rounded"><p className="text-xs font-medium">Author proposal</p><p className="whitespace-pre-wrap break-words">{item.proposedText}</p></div>
     </div><p>Author reason: {item.reason}</p>
     {item.status==='pending'?<>
       <label className="block">Decision<select className="block w-full border border-[var(--ds-border)] rounded p-2" disabled={busy} value={drafts[item.id]?.decision??''} onChange={e=>{if(e.target.value)update(item.id,{decision:e.target.value as ClauseDecision['decision']});}}>
         <option value="">Choose decision</option><option value="accepted">Accept</option><option value="rejected">Reject</option><option value="countered">Counter proposal</option>
       </select></label>
       {drafts[item.id]?.decision==='countered'&&<label className="block">Counter replacement<textarea className="block w-full border border-[var(--ds-border)] rounded p-2" rows={3} maxLength={2000} value={drafts[item.id]?.counterText??''} disabled={busy} onChange={e=>update(item.id,{counterText:e.target.value})}/></label>}
       <label className="block">Decision reason<textarea className="block w-full border border-[var(--ds-border)] rounded p-2" rows={2} maxLength={500} value={drafts[item.id]?.note??''} disabled={busy} onChange={e=>update(item.id,{note:e.target.value})}/></label>
     </>:<>{item.responseNote&&<p>Publisher response: {item.responseNote}</p>}{item.counterText&&<p className="whitespace-pre-wrap break-words">Counter: {item.counterText}</p>}</>}
   </div>)}
   {pending.length>0&&<Button size="sm" variant="primary" disabled={busy||!valid} onClick={()=>void onResolve(pending.map(item=>drafts[item.id]))}>Apply decisions &amp; create redraft</Button>}
 </section>;
}
