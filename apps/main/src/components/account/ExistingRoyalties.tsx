import {useEffect,useState} from 'react';
import type {User} from 'firebase/auth';
import {publishingToken} from '../../features/account/publishingToken';

type Entry={id:string;title:string;period:string;channel:string;units:number;amount:number;status:string;paymentDate?:string};
const money=(value:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(value/100);

export function useExistingRoyalties(user:User|null,enabled:boolean){
  const [state,setState]=useState<{key:string;rows?:Entry[];failed?:boolean}>({key:''});
  const [attempt,retry]=useState(0);
  const key=enabled&&user?.emailVerified&&user.email ? user.uid+'|'+user.email : '';
  useEffect(()=>{
    if(!key||!user)return;
    const controller=new AbortController();
    const signal=controller.signal;
    void (async()=>{
      try{
        const token=await publishingToken(user);
        if(!token||signal.aborted)return;
        const response=await fetch('/api/v1/account/existing-royalties',{method:'POST',signal,
          headers:{Authorization:'Bearer '+token}});
        if(!response.ok)throw Error();
        const data=await response.json();
        if(!signal.aborted)setState({key,rows:data.active===true?data.statements:undefined});
      }catch{if(!signal.aborted)setState({key,failed:true});}
    })();
    return ()=>controller.abort();
  },[user,key,attempt]);
  return {rows:key&&key===state.key?state.rows:undefined,failed:Boolean(key&&key===state.key&&state.failed),
    refresh:()=>{setState({key:''});retry(n=>n+1);}};
}

export function ExistingRoyalties({rows,onPlans,refresh}:{rows:Entry[];onPlans:()=>void;refresh:()=>void}){
  const total=rows.reduce((sum,r)=>sum+r.amount,0);
  const paid=rows.reduce((sum,r)=>sum+(r.status==='Paid'?r.amount:0),0);
  return <section aria-label="Royalty dashboard" className="mb-6 space-y-4 rounded-2xl border border-[#E2E6EC] bg-white p-5 text-[#0A2A66]">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-semibold">My royalties</h2>
      <button type="button" className="min-h-11 text-sm font-semibold" onClick={refresh}>Refresh</button>
    </div>
    {rows.length===0?<p>No statements published yet. Your publisher will share them here.</p>:<>
      <dl className="grid gap-3 sm:grid-cols-3">
        {(['Earned','Paid','Outstanding']).map((label,i)=><div key={label} className="rounded-xl bg-[#F5F7FA] p-4">
          <dt className="text-sm text-[#53647C]">{label}</dt><dd className="font-semibold tabular-nums">{money([total,paid,total-paid][i])}</dd>
        </div>)}
      </dl>
      <ul className="divide-y divide-[#E2E6EC]">
        {[...rows].sort((a,b)=>String(b.period).localeCompare(String(a.period))).map(row=>
          <li key={row.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
            <div><strong>{row.title}</strong><p>{row.period} · {row.channel} · {row.units} units</p></div>
            <div><strong>{money(row.amount)}</strong><p>{row.status} {row.paymentDate}</p></div>
          </li>)}
      </ul>
    </>}
    <button type="button" className="min-h-11 rounded-xl bg-[#0A2A66] px-4 text-sm font-semibold text-white" onClick={onPlans}>Choose a plan for a new book</button>
  </section>;
}
