import {storeAsset} from './storeRoutes';
export type CoverVariant={width:number;url:string};
export function projectCoverVariants(value:unknown):CoverVariant[]|undefined{
 if(!Array.isArray(value))return undefined;
 const found=new Map<number,CoverVariant>();
 for(const raw of value.slice(0,24)){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))continue;
  const {width,url}=raw as Record<string,unknown>;
  if(typeof width!=='number'||!Number.isInteger(width)||width<120||width>2400||typeof url!=='string'||url.length>2048||/[\s,]/.test(url))continue;
  let safe='';
  if(/^\/assets\/[\w./%-]+$/.test(url)&&!url.includes('..')&&!/%(?:2e|2f|5c|25)/i.test(url))safe=url;
  else{try{const u=new URL(url);if(u.protocol==='https:'&&!u.username&&!u.password)safe=u.href;}catch{}}
  if(safe&&!/[\s,]/.test(safe)&&!found.has(width))found.set(width,{width,url:safe});
 }
 return [...found.values()].sort((a,b)=>a.width-b.width).slice(0,8);
}
export function coverSrcSet(variants?:CoverVariant[],base='/'){
 return variants?.length?variants.map(v=>storeAsset(v.url,base)+' '+v.width+'w').join(', '):undefined;
}
export const cardSizes='(max-width: 650px) 42vw, (max-width: 1000px) 29vw, 240px';
