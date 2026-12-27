import React,{useState} from 'react';
import type {PublishingOperationsAdapter} from '../../backend/publishingOperations';

type Api=Pick<PublishingOperationsAdapter,'listPromoCodes'|'savePromoCode'>;
type Data=Awaited<ReturnType<Api['listPromoCodes']>>;
type Offer=Data['offers'][number];
const money=(paise:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(paise/100);
const field='mt-1 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900';
const button='rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium disabled:opacity-50';
function localTime(iso:string){
  const d=new Date(iso);
  return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
}

export function PromoCodes({api}:{api:Api}){
  const [data,setData]=useState<Data>();
  const [edit,setEdit]=useState<Offer|null>();
  const [kind,setKind]=useState<Offer['kind']>('percent');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  function open(offer:Offer|null){
    setEdit(offer);setKind(offer?.kind??'percent');setMessage('');
  }
  async function sync(input?:object){
    if(busy)return;
    setBusy(true);setMessage('');
    let saved=false;
    try{
      if(input){await api.savePromoCode(input);saved=true;}
      setEdit(undefined);
      setData(await api.listPromoCodes());
      if(saved)setMessage('Offer saved.');
    }catch{
      setMessage(saved?'Offer saved. Refresh to see changes.':input?
        'Unable to save. Check code, limits, expiry and eligibility, or refresh for the latest version.':
        'Unable to load offers. Check admin access and retry.');
    }finally{setBusy(false);}
  }
  function submit(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const value=Number(form.get('value'));
    const maxUses=Number(form.get('maxUses'));
    const email=String(form.get('email')).trim();
    const planId=form.get('planId');
    if(kind==='percent'&&value===100&&(!email||maxUses!==1||planId==='*')){
      setMessage('For 100% off, select one plan, enter the verified author email and limit use to 1.');return;
    }
    void sync({action:edit?'edit':'create',revision:edit?.revision,code:form.get('code'),email,planId,
      kind,value:kind==='fixed'?Math.round(value*100):value,maxUses,
      expiresAt:new Date(String(form.get('expiry'))).toISOString()});
  }
  return <details className="mb-4 rounded-xl border border-slate-200 p-4 text-sm"
    onToggle={e=>{if(e.currentTarget.open&&!data&&!busy)void sync();}}>
    <summary className="cursor-pointer font-semibold">Offers &amp; Promo Codes</summary>
    <div className="mt-4 space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy} onClick={()=>void sync()}>Refresh offers</button>
        {data&&<button type="button" className={button} disabled={busy} onClick={()=>open(null)}>New code</button>}
      </div>
      <div role="status">{busy?'Updating offers…':message}</div>
      {data&&edit!==undefined&&<form key={edit?.code??'create'} onSubmit={submit}>
        <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label>Promo code<input className={field} name="code" required minLength={3} maxLength={32}
            readOnly={!!edit} defaultValue={edit?.code} autoComplete="off"/></label>
          <label>Publishing plan<select className={field} name="planId" defaultValue={edit?.planId??'*'}>
            <option value="*">All eligible plans</option>
            {data.plans.map(p=><option key={p.planId} value={p.planId}>{p.planName} · {money(p.basePricePaise)}</option>)}
          </select></label>
          <label>Discount type<select className={field} value={kind} onChange={e=>setKind(e.target.value as Offer['kind'])}>
            <option value="percent">Percentage</option><option value="fixed">Fixed amount</option>
          </select></label>
          <label>Discount ({kind==='percent'?'%':'₹'})<input className={field} name="value" type="number" required
            min={kind==='percent'?1:0.01} max={kind==='percent'?(data.testEnabled?100:99):undefined}
            step={kind==='percent'?1:0.01} defaultValue={edit?(edit.kind==='fixed'?edit.value/100:edit.value):undefined}/></label>
          <label>Total uses<input className={field} name="maxUses" type="number" required min={Math.max(1,edit?.uses??0)} max={10000} defaultValue={edit?.maxUses??1}/></label>
          <label>Expires (local time)<input className={field} name="expiry" type="datetime-local" required defaultValue={edit?localTime(edit.expiresAt):''}/></label>
          <label>Restrict to author email<input className={field} name="email" type="email" maxLength={254} autoComplete="off" defaultValue={edit?.email}/></label>
          <p className="self-center text-xs">One use per author, counted on submission. Edits apply to new requests only.
            {data.testEnabled&&' For 100% off, choose one plan, one verified email and one use. No billing or physical fulfilment.'}</p>
          <div className="flex flex-wrap items-end gap-2">
            <button className="rounded-lg bg-blue-900 px-4 py-2 font-medium text-white">{edit?'Save changes':'Create code'}</button>
            <button className={button} type="button" onClick={()=>setEdit(undefined)}>Cancel</button>
          </div>
        </fieldset>
      </form>}
      {data?.offers.length===0&&<p>No offers yet.</p>}
      {data?.offers.map(o=><div className="space-y-2 border-t border-slate-200 pt-3 break-words" key={o.code}>
        <strong>{o.code} · {o.kind==='percent'?o.value+'%':money(o.value)} · {!o.active?'Disabled':o.uses>=o.maxUses?'Used up':Date.parse(o.expiresAt)<=Date.now()?'Expired':'Active'}</strong>
        <p>{data.plans.find(p=>p.planId===o.planId)?.planName??(o.planId==='*'?'All eligible plans':o.planId)} · {o.email||'All verified authors'} · {o.uses}/{o.maxUses} used · Expires {new Date(o.expiresAt).toLocaleString()}</p>
        <div className="flex gap-2">
          <button type="button" className={button} disabled={busy} onClick={()=>open(o)}>Edit</button>
          <button type="button" className={button} disabled={busy} onClick={()=>void sync({action:'toggle',code:o.code,revision:o.revision,active:!o.active})}>{o.active?'Disable':'Enable'}</button>
        </div>
        {o.recent.length>0&&<details><summary className="cursor-pointer">Recent uses</summary>
          {o.recent.map(u=><p key={u.requestId}>{new Date(u.at).toLocaleString()} · {u.requestId} · {money(u.discountPaise)}</p>)}
        </details>}
      </div>)}
    </div>
  </details>;
}
