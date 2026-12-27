// Contract rehearsal only. Explicit loopback target; no production origin or automatic network calls.
export type Capabilities={files:boolean;publisher:boolean;operations:boolean;transfers:boolean;catalogue:boolean};
export type ProjectSummary={id:string;bookTitle:string;authorName:string;state:string;stage:string;planName:string;targetDate:string|null};
export type Directory={rows:ProjectSummary[];nextCursor:string|null};
export type SessionRole='publisher'|'author';
export type Result<T>={kind:'available';data:T}|{kind:'unavailable'|'denied'|'disabled'|'invalid_response';message:string};
type TokenProvider=()=>Promise<string|null>;
const record=(x:unknown):x is Record<string,unknown>=>typeof x==='object'&&x!==null&&!Array.isArray(x);
const fields=['files','publisher','operations','transfers','catalogue'] as const;
function capabilities(x:unknown):Capabilities|null{
 if(!record(x)||!fields.every(k=>typeof x[k]==='boolean'))return null;
 return {files:x.files as boolean,publisher:x.publisher as boolean,operations:x.operations as boolean,transfers:x.transfers as boolean,catalogue:x.catalogue as boolean};
}
function directory(x:unknown):Directory|null{
 if(!record(x)||!Array.isArray(x.rows)||x.rows.length>50||(x.nextCursor!==null&&typeof x.nextCursor!=='string'))return null;
 const rows:ProjectSummary[]=[];
 for(const row of x.rows){
  if(!record(row)||!['id','bookTitle','authorName','state','stage','planName'].every(k=>typeof row[k]==='string')||(row.targetDate!==null&&typeof row.targetDate!=='string'))return null;
  rows.push({id:row.id as string,bookTitle:row.bookTitle as string,authorName:row.authorName as string,state:row.state as string,stage:row.stage as string,planName:row.planName as string,targetDate:row.targetDate as string|null});
 }
 return {rows,nextCursor:x.nextCursor as string|null};
}
export function createReadClient(config:{enabled:boolean;origin:string;role:SessionRole;token:TokenProvider},request:typeof fetch=fetch){
 // The production gateway contract is deliberately NOT activated. No remote origins or URL credentials.
 let origin:URL|null=null;try{origin=new URL(config.origin)}catch{/* invalid config */}
 const allowed=config.enabled&&!!origin&&origin.protocol==='http:'&&origin.hostname==='127.0.0.1'&&!!origin.port&&config.origin===origin.origin;
 async function read<T>(route:'capabilities'|'directory',body:Record<string,unknown>,decode:(x:unknown)=>T|null,token:string):Promise<Result<T>>{
  if(!allowed)return {kind:'disabled',message:'Local contract rehearsal is disabled.'};
  try{
   const response=await request(origin!.origin+'/.netlify/functions/projects/'+route,{method:'POST',headers:{'Authorization':'Bearer '+token,'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(body),cache:'no-store',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(10000)});
   if(response.status===401||response.status===403)return {kind:'denied',message:'Access denied or session expired.'};
   if(!response.ok)return {kind:'unavailable',message:'Service unavailable.'};
   if(!response.headers.get('content-type')?.toLowerCase().includes('application/json'))return {kind:'invalid_response',message:'Unexpected response.'};
   const length=Number(response.headers.get('content-length')||0);if(length>262144)return {kind:'invalid_response',message:'Response exceeds rehearsal limit.'};
   const reader=response.body?.getReader();if(!reader)return {kind:'invalid_response',message:'Missing response body.'};
   const decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>262144)return {kind:'invalid_response',message:'Response exceeds rehearsal limit.'};raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{await reader.cancel().catch(()=>{});}
   let value:unknown;try{value=JSON.parse(raw)}catch{return {kind:'invalid_response',message:'Invalid response.'}}
   const data=decode(value);return data===null?{kind:'invalid_response',message:'Unexpected response shape.'}:{kind:'available',data};
  }catch{return {kind:'unavailable',message:'Service or session verification unavailable.'}}
 }
 async function session():Promise<Result<string>>{if(!allowed)return {kind:'disabled',message:'Local contract rehearsal is disabled.'};try{const token=await config.token();return token&&/^\S+$/.test(token)?{kind:'available',data:token}:{kind:'denied',message:'Verified session required.'};}catch{return {kind:'unavailable',message:'Session verification unavailable.'}}}
 async function checkRole(token:string):Promise<Result<Capabilities>>{
  const result=await read('capabilities',{},capabilities,token);
  if(result.kind==='available'&&result.data.publisher!==(config.role==='publisher'))return {kind:'denied',message:'Session role does not match this workspace.'};
  return result;
 }
 return {async capabilities():Promise<Result<Capabilities>>{const auth=await session();return auth.kind==='available'?checkRole(auth.data):auth},async directory(cursor?:string):Promise<Result<Directory>>{
  if(cursor!==undefined&&(!cursor||cursor.length>2048))return {kind:'invalid_response',message:'Invalid page cursor.'};
  const auth=await session();if(auth.kind!=='available')return auth;
  const role=await checkRole(auth.data);if(role.kind!=='available')return role;
  // No authorId supplied by client; actual API derives scope from verified UID.
  return read('directory',{limit:25,...(cursor?{cursor}:{})},directory,auth.data);
 }};
}
