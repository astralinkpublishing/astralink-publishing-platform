// Opt-in, tab-scoped intake draft. Never persist billing, tokens, signatures or payment data.
// A restored draft always returns to Book details so current plan terms are checked again.
export interface CanonicalSessionDraft {
  planId:string; name:string; phone:string; title:string; language:string; genre:string; pages:string;
  requirements:string; usesPenName:boolean; penName:string; planComment:string; agreementComment:string;
}
type DraftStorage = Pick<Storage,'getItem'|'setItem'|'removeItem'>;
const ttl=2*60*60*1000;
const limits={planId:128,name:160,phone:24,title:240,language:80,genre:100,pages:5,requirements:1500,penName:120,planComment:2000,agreementComment:2000} as const;
export function canonicalDraftKey(uid:string,apiOrigin:string,initialPlanId:string):string{
 return 'astralink:canonical-intake:v1:'+encodeURIComponent(JSON.stringify([uid,apiOrigin,initialPlanId]));
}
function clean(value:unknown):CanonicalSessionDraft|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const row=value as Record<string,unknown>;
 if(typeof row.usesPenName!=='boolean')return null;
 const fields=Object.keys(limits) as (keyof typeof limits)[];
 if(fields.some(key=>typeof row[key]!=='string'||(row[key] as string).length>limits[key]))return null;
 return {...Object.fromEntries(fields.map(key=>[key,row[key]])),usesPenName:row.usesPenName} as CanonicalSessionDraft;
}
export function readCanonicalSessionDraft(storage:DraftStorage|null,key:string,now=Date.now()):CanonicalSessionDraft|null{
 try{
  const raw=storage?.getItem(key);if(!raw)return null;
  const entry=JSON.parse(raw);
  const data=entry?.scope===key&&typeof entry.savedAt==='number'&&entry.savedAt<=now&&now-entry.savedAt<ttl?clean(entry.data):null;
  if(!data)storage?.removeItem(key);
  return data;
 }catch{return null;}
}
export function writeCanonicalSessionDraft(storage:DraftStorage|null,key:string,draft:CanonicalSessionDraft,now=Date.now()):boolean{
 try{
  if(!storage)return false;
  const data=clean(draft);if(!data)return false;
  storage.setItem(key,JSON.stringify({scope:key,savedAt:now,data}));
  return true;
 }catch{return false;}
}
export function clearCanonicalSessionDraft(storage:DraftStorage|null,key:string):void{
 try{storage?.removeItem(key);}catch{/* storage may be disabled */}
}
export function canonicalTabStorage():DraftStorage|null{
 try{return typeof window==='undefined'?null:window.sessionStorage;}catch{return null;}
}
