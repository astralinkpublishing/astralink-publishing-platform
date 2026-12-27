// Main 30 isolated review bridge. Deliberately separate from the dormant broad CRUD client.
export interface FeedPreview {digest:string;guardRevision:number;capabilities:{publicationApprover:boolean;storefrontPreview:boolean};data:{books:Record<string,unknown>[];authors:Record<string,unknown>[]}}
type Result<T>={kind:'ok';data:T}|{kind:'disabled'|'denied'|'conflict'|'unavailable'};
function object(x:unknown):x is Record<string,unknown>{return !!x&&typeof x==='object'&&!Array.isArray(x);}
const digest=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const generation=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
function parsePreview(x:unknown):FeedPreview|null{
 if(!object(x)||!digest(x.digest)||!generation(x.guardRevision)||!object(x.capabilities)||typeof x.capabilities.publicationApprover!=='boolean'||x.capabilities.storefrontPreview!==true||!object(x.data)||!Array.isArray(x.data.books)||!Array.isArray(x.data.authors)||x.data.books.length>1000||x.data.authors.length>1000||!x.data.books.every(object)||!x.data.authors.every(object))return null;
 return {digest:x.digest,guardRevision:x.guardRevision,capabilities:{publicationApprover:x.capabilities.publicationApprover,storefrontPreview:true},data:{books:x.data.books,authors:x.data.authors}};
}
async function bounded(res:Response){
 if(res.headers.get('content-type')?.split(';')[0].trim()!=='application/json'||!res.body)return null;
 const reader=res.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,body='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8*1024*1024){await reader.cancel();return null;}body+=decoder.decode(value,{stream:true});}return JSON.parse(body+decoder.decode());}
 finally{reader.releaseLock();}
}
export function createCatalogueApprovalReviewClient(config:{enabled:boolean;origin:string;getIdToken:()=>Promise<string|null>},request:typeof fetch=fetch){
 // The current backend is exclusively isolated Main. No arbitrary HTTPS token destinations.
 const enabled=config.enabled&&config.origin==='http://127.0.0.1:3001'&&(typeof window==='undefined'||window.location.origin===config.origin);
 async function call<T>(path:string,parse:(x:unknown)=>T|null,body?:Record<string,unknown>):Promise<Result<T>>{
  if(!enabled)return {kind:'disabled'};
  const token=await config.getIdToken().catch(()=>null);
  if(!token||!/^[^\s]{1,8192}$/.test(token))return {kind:'denied'};
  try{
   const res=await request(config.origin+'/api/admin/v1/catalogue'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)});
   if(res.status===401||res.status===403)return {kind:'denied'};
   if(res.status===409)return {kind:'conflict'};
   if(!res.ok||!(/\bno-store\b/i.test(res.headers.get('cache-control')||'')))return {kind:'unavailable'};
   const raw=await bounded(res);
   if(!object(raw)||raw.apiVersion!=='bookstore.v1')return {kind:'unavailable'};
   const value=parse(raw.data);return value===null?{kind:'unavailable'}:{kind:'ok',data:value};
  }catch{return {kind:'unavailable'};}
 }
 return {
  preview:()=>call('/feed/preview',parsePreview),
  approve:(preview:FeedPreview):Promise<Result<{revision:string}>>=>{
   if(!enabled)return Promise.resolve({kind:'disabled'});
   if(!preview.capabilities.publicationApprover||!digest(preview.digest)||!generation(preview.guardRevision))return Promise.resolve({kind:'denied'});
   return call('/feed/approve',x=>object(x)&&x.revision===preview.digest?{revision:preview.digest}:null,{digest:preview.digest,guardRevision:preview.guardRevision});
  }
 };
}
