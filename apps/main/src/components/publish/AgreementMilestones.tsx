import type { AgreementProgress } from '../../features/agreements/canonicalRequestClient';
const milestones=['Draft','Submitted','Review','Approved','Signing','Signed'] as const;
const positions={submitted:1,review:2,approved:3,signing:4,signed:5,closed:-1,verification_required:4};
export function AgreementMilestones({progress,status}:{progress?:AgreementProgress;status:string}){
 const current=progress?positions[progress.milestone]:status==='received'?1:status==='preparing'||status==='changes_requested'?2:status==='ready'||status==='invitation_required'?3:status==='completed'?4:-1;
 if(current<0)return <p role="status" className="text-sm">Request closed</p>;
 const verified=progress?.executionVerified===true;
 return <div className="space-y-2" aria-label="Agreement progress">
  <ol className="grid grid-cols-6 gap-1 text-center text-[10px] sm:text-xs">
   {milestones.map((label,i)=><li key={label} aria-current={i===current?'step':undefined} className="relative min-w-0">
    {i>0&&<span aria-hidden="true" className={'absolute right-1/2 top-3 h-0.5 w-full '+(i<=current?'bg-[#0A2A66]':'bg-[#E2E6EC]')}/>}
    <span className={'relative z-10 mx-auto mb-1 grid size-6 place-items-center rounded-full border '+(i<current||(i===5&&verified)?'bg-[#0A2A66] text-white border-[#0A2A66]':i===current?'bg-white border-[#CE6C2F] text-[#0A2A66]':'bg-white border-[#E2E6EC] text-[#53647C]')}>{i<current||(i===5&&verified)?<span aria-label="Complete">✓</span>:i+1}</span>
    <span className="break-words">{label}</span>
   </li>)}
  </ol>
  {progress?.awaitingParty&&<p role="status" className="text-xs text-[#53647C]">{progress.awaitingParty==='publisher'?'Awaiting Astralink signature':'Awaiting author signature'}</p>}
  {(progress?.milestone==='verification_required'||(!progress&&status==='completed'))&&<p role="status" className="text-xs text-[#53647C]">Agreement execution verification is not available here. Refresh or open My Agreement.</p>}
 </div>;
}
