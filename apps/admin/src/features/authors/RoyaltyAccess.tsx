import {useRef,useState,type FormEvent} from 'react';
import {Button,Input,Select} from '@/design-system';
import {publishingApiUrl} from '../../backend/publishingOperations';

type Props={authors:{id:string;name:string;portalEmail?:string}[];getBearerToken:()=>Promise<string|null>};
type Result={active:boolean;authorId?:string;name?:string;linked?:boolean};

export default function RoyaltyAccess({authors,getBearerToken}:Props) {
  const [email,setEmail]=useState('');
  const [access,setAccess]=useState<Result|null>(null);
  const [selected,setSelected]=useState('');
  const [busy,setBusy]=useState(false);
  const [note,setNote]=useState('');
  const [plan,setPlan]=useState('');
  const [format,setFormat]=useState('paperback');
  const lock=useRef(false);
  const retry=useRef('');
  async function send(action:string,form?:HTMLFormElement){
    if(lock.current)return;
    lock.current=true;
    setBusy(true);
    setNote('');
    const fields=form?Object.fromEntries(new FormData(form)): {};
    try {
      const base=publishingApiUrl()?.replace(/\/+$/,'');
      const token=await getBearerToken();
      if(!base||!token)throw Error();
      const book=action==='book';
      if(book&&!retry.current)retry.current=crypto.randomUUID();
      const response=await fetch(base+'/api/v1/'+(book?'publishing-projects':'admin/royalty-access'),{
        method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',
          ...(book?{'idempotency-key':retry.current}:{})},
        body:JSON.stringify(book?{authorId:access?.authorId,title:fields.title,plan,target:'',
          royaltyOnly:true,manualPublication:{language:fields.language,format}}:
          {action,email:email.trim(),authorId:action==='grant'?(selected==='__new__'?'':selected):access?.authorId,name:fields.name})
      });
      if(!response.ok){
        if(book&&response.status===400)retry.current='';
        setNote(response.status===409?'Check the email and author record. Look up access before retrying.':
          response.status===403?'Administrator access required.':'Could not confirm the change. Check the records before retrying.');
        return;
      }
      const result=await response.json();
      if(book){
        if(!result.id)throw Error();
        retry.current='';
        form?.reset();
        setNote('Book saved. Refresh this page, then open Royalties to add a statement.');
      } else {
        setAccess(result);
        if(action==='revoke')setSelected('');
        if(action==='grant')setNote('Access enabled. The author must verify this email to view royalties.');
        if(action==='revoke')setNote('Access revoked. Statements are saved.');
      }
    }catch{setNote('Unable to confirm access. Check your connection and look up the email again.');}
    finally{lock.current=false;setBusy(false);}
  }
  const submit=(action:string)=>(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();void send(action,event.currentTarget);
  };
  return <details className="rounded-xl border border-[var(--ds-border)] p-4">
    <summary className="cursor-pointer font-semibold">Existing author · Royalty only</summary>
    <fieldset disabled={busy} className="mt-4 min-w-0 space-y-4 text-sm">
      <form onSubmit={submit('lookup')} className="flex flex-wrap items-end gap-3">
        <Input label="Author sign-in email" type="email" required maxLength={160} value={email}
          onChange={e=>{setEmail(e.target.value);setSelected('');setPlan('');setAccess(null);setNote('');retry.current='';}}/>
        <Button type="submit" variant="secondary">Check access</Button>
      </form>
      {access&&!access.active&&<form onSubmit={submit('grant')} className="space-y-3">
        <Select label="Author profile" value={selected} required onValueChange={setSelected}
          options={[{label:'Create a private author profile',value:'__new__'},
            ...authors.map(a=>({label:a.name+' · '+(a.portalEmail||a.id),value:a.id}))]}/>
        {selected==='__new__'&&<Input name="name" label="Author name" required maxLength={100}/>}
        <p>Verify the email and profile. This shares all published royalty statements for this author.</p>
        <Button type="submit" disabled={!selected}>Enable royalty access</Button>
      </form>}
      {access?.active&&<>
        <p><strong>{access.name}</strong> · {access.authorId} · {access.linked?'Linked':'Access enabled'}</p>
        <details><summary className="cursor-pointer">Add a previously published book</summary>
          <form onSubmit={submit('book')} className="mt-3 grid gap-3 sm:grid-cols-2">
            <Input name="title" label="Book title" required maxLength={180}/>
            <Input name="language" label="Language" required maxLength={60}/>
            <Select value={format} onValueChange={setFormat} label="Published format" options={[{value:'paperback',label:'Paperback'},{value:'ebook',label:'Ebook'},{value:'both',label:'Both'}]}/>
            <Select value={plan} onValueChange={setPlan} required label="Original plan reference" options={[...['Orbit','Galaxy','Infinity','Elite'].map(value=>({value,label:value}))]}/>
            <Button type="submit" disabled={!plan}>Save published book</Button>
          </form>
        </details>
        <Button type="button" variant="destructive" onClick={()=>{if(window.confirm('Revoke royalty access for '+email+'?'))void send('revoke');}}>Revoke royalty access</Button>
      </>}
      {(busy||note)&&<p role="status">{busy?'Checking…':note}</p>}
    </fieldset>
  </details>;
}
