import {API_PREFIX,IntegrationError,invalid} from './contracts';
export type Fetcher=typeof fetch;
type Access='public'|'private-read';
const MAX_JSON=8*1024*1024,MAX_PDF=20*1024*1024;
const code=(status:number)=>status===401?'unauthenticated':status===403?'forbidden':status===404?'not_found':status===409?'conflict':status===429?'rate_limited':'unavailable';
export function centralOrigin(origin:string,allowLoopback=false){
 try{const u=new URL(origin);if(u.origin!==origin||u.username||u.password)return null;if(u.protocol==='https:'||allowLoopback&&u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname))return u.origin;}catch{}return null;
}
export function pathId(id:string){if(!id||id.length>160||id==='.'||id==='..'||id.includes('%')||/[\\/\u0000-\u001f\u007f]/.test(id))return invalid();return encodeURIComponent(id);}
export async function boundedBytes(response:Response,limit:number){
 const declared=response.headers.get('content-length');if(declared&&Number(declared)>limit)return invalid();
 if(!response.body)return invalid();
 const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();return invalid();}chunks.push(value);}}finally{reader.releaseLock();}
 const result=new Uint8Array(size);let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.byteLength;}return result;
}
export function createTransport({origin,access,fetcher=fetch,allowLoopback=false}:{origin:string;access:Access;fetcher?:Fetcher;allowLoopback?:boolean}){
 const trusted=centralOrigin(origin,access==='public'&&allowLoopback);
 async function get(path:string,params:URLSearchParams|undefined,signal:AbortSignal|undefined,pdf=false){
  if(!trusted)throw new IntegrationError('disconnected');
  if(!/^\/[A-Za-z0-9_%-]+(?:\/[A-Za-z0-9_%-]+)*$/.test(path))return invalid();
  const u=new URL(API_PREFIX+path,trusted);
  if(u.origin!==trusted||!u.pathname.startsWith(API_PREFIX+'/')||u.pathname!==API_PREFIX+path)return invalid();
  if(params)u.search=params.toString();
  const timeout=AbortSignal.timeout(12000),combined=signal?AbortSignal.any([signal,timeout]):timeout;
  try{
   const res=await fetcher(u.href,{method:'GET',credentials:access==='public'?'omit':'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{Accept:pdf?'application/pdf':'application/json'},signal:combined});
   if(!res.ok)throw new IntegrationError(code(res.status));
   if(access==='private-read'&&!/\bno-store\b/i.test(res.headers.get('cache-control')||''))return invalid();
   const mime=(res.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
   if(pdf){if(mime!=='application/pdf')return invalid();const content=await boundedBytes(res,MAX_PDF);if(new TextDecoder().decode(content.slice(0,5))!=='%PDF-')return invalid();return new Blob([content.buffer],{type:'application/pdf'});}
   if(mime!=='application/json')return invalid();
   const content=await boundedBytes(res,MAX_JSON);let json:unknown;try{json=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(content));}catch{return invalid();}
   return json;
  }catch(e){if(e instanceof IntegrationError)throw e;throw new IntegrationError(signal?.aborted?'aborted':'unavailable');}
 }
 return {json:async(path:string,params?:URLSearchParams,signal?:AbortSignal)=>get(path,params,signal),pdf:async(path:string,signal?:AbortSignal)=>{const x=await get(path,undefined,signal,true);if(!(x instanceof Blob))return invalid();return x;}};
}
