import {useEffect,useState,useRef} from 'react';
import {Button} from '../../../design-system';
import {fetchConnectedJson} from '../../../backend/repositories';
type State={enabled:boolean;status:'not_sent'|'sending'|'accepted'|'failed'|'unknown';attempt:number;updatedAt:string|null};
const labels:Record<State['status'],string>={not_sent:'Not sent',sending:'Sending — check status before trying again',accepted:'Email accepted by provider (delivery not confirmed)',failed:'Email failed — you can resend',unknown:'Delivery uncertain — contact administrator before resending'};
export default function AgreementEmailDelivery({requestId,apiBaseUrl,getBearerToken}:{requestId:string;apiBaseUrl:string|null;getBearerToken?:()=>Promise<string|null>}){
 const [state,setState]=useState<State|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
 const inFlight=useRef(false);
 const path='/api/v1/author-invitations/agreement/'+encodeURIComponent(requestId)+'/email';
 const base=apiBaseUrl?.trim().replace(/\/+$/,'')||null;
 useEffect(()=>{let current=true;setError('');void fetchConnectedJson<State>(base,getBearerToken??(async()=>null),'Email invitation',path,{method:'GET'}).then(r=>{if(current)setState(r);},()=>{if(current)setState(null);});return()=>{current=false;};},[base,getBearerToken,path,refresh]);
 async function send(){
  if(!state?.enabled||inFlight.current)return;
  inFlight.current=true;setBusy(true);setError('');
  try{const next=await fetchConnectedJson<State>(base,getBearerToken??(async()=>null),'Email invitation',path,{method:'POST',body:JSON.stringify({expectedAttempt:state.attempt,resend:state.attempt>0})});setState(next);}
  catch(e){setError(e instanceof Error?e.message:'Unable to confirm email status. Refresh before retrying.');setRefresh(v=>v+1);}
  finally{inFlight.current=false;setBusy(false);}
 }
 if(!state?.enabled)return null;
 const blocked=state.status==='sending'||state.status==='unknown'||state.attempt>=5;
 return <div className="space-y-2"><p role="status" className="text-sm">{labels[state.status]}</p><div className="flex flex-wrap gap-2"><Button variant="primary" size="sm" loading={busy} disabled={blocked||busy} onClick={()=>void send()}>{state.attempt?'Resend invitation':'Send invitation'}</Button><Button variant="secondary" size="sm" disabled={busy} onClick={()=>setRefresh(v=>v+1)}>Refresh email status</Button></div>{blocked&&(state.status==='sending'||state.status==='unknown')&&<p className="text-xs">Do not prepare a new manual draft until this attempt is reconciled; a new invitation invalidates the previous code.</p>}{error&&<p role="alert" className="text-sm">{error}</p>}</div>;
}
