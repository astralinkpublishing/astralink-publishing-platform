import {projectCoverVariants,type CoverVariant} from './responsiveImages';
export type EditionAvailability='in_stock'|'out_of_stock'|'preorder'|'unknown';
export type PublicEdition = {id:string; published:true; format:string; language?:string; isbn?:string; sku?:string; medusaVariantId?:string; priceMinor?:number; currency?:'INR'; availability:EditionAvailability; cover?:string; coverVariants?:CoverVariant[]; gallery:string[]; purchaseUrl?:string; pages?:number};
export type ProductMetadata={medusaProductId?:string; coverVariants?:CoverVariant[]; gallery?:string[]; editions?:PublicEdition[]; relatedBookIds?:string[]};
const obj=(x:unknown):Record<string,unknown>=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
const text=(x:unknown,max=120)=>typeof x==='string'?x.trim().slice(0,max):'';
export const safeRecordId=(x:unknown)=>typeof x==='string'&&x.length<=160&&x.trim()===x&&x!=='.'&&x!=='..'&&x.length>0&&!x.includes('%')&&!/[\\/\u0000-\u001f\u007f]/.test(x)?x:'';
function https(x:unknown){try{const u=new URL(text(x,2048));return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch{return '';}}
function image(x:unknown){const v=text(x,2048);return /^\/assets\/[\w./%-]+$/.test(v)&&!v.includes('..')&&!/%(?:2e|2f|5c|25)/i.test(v)?v:https(v);}
function images(x:unknown){return Array.isArray(x)?[...new Set(x.slice(0,24).map(image).filter(Boolean))].slice(0,8):[];}
function minor(x:unknown){return typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=9999999999?x:undefined;}
export function projectProductMetadata(value:unknown):ProductMetadata{
 const r=obj(value),result:ProductMetadata={};
 const pid=text(r.medusaProductId);if(/^prod_[A-Za-z0-9_-]+$/.test(pid))result.medusaProductId=pid;
 if(Array.isArray(r.coverVariants))result.coverVariants=projectCoverVariants(r.coverVariants);
 if(Array.isArray(r.gallery))result.gallery=images(r.gallery);
 if(Array.isArray(r.relatedBookIds))result.relatedBookIds=[...new Set(r.relatedBookIds.slice(0,50).map(safeRecordId).filter(Boolean))].slice(0,8);
 if(Array.isArray(r.editions)){
  const seen=new Set<string>(),variants=new Set<string>();result.editions=[];
  for(const raw of r.editions.slice(0,50)){
   const e=obj(raw),id=safeRecordId(e.id),format=text(e.format,80),variant=text(e.medusaVariantId),variantId=/^variant_[A-Za-z0-9_-]+$/.test(variant)?variant:undefined;
   if(e.published!==true||e.archivedAt||!id||!format||seen.has(id)||variantId&&variants.has(variantId))continue;
   seen.add(id);if(variantId)variants.add(variantId);
   const price=e.currency==='INR'?minor(e.priceMinor):undefined;
   const availability=['in_stock','out_of_stock','preorder'].includes(String(e.availability))?e.availability as EditionAvailability:'unknown';
   result.editions.push({id,published:true,format,language:text(e.language,80)||undefined,isbn:text(e.isbn,40)||undefined,sku:text(e.sku,80)||undefined,medusaVariantId:variantId,priceMinor:price,currency:price!==undefined?'INR':undefined,availability,cover:image(e.cover)||undefined,coverVariants:projectCoverVariants(e.coverVariants),gallery:images(e.gallery),purchaseUrl:https(e.purchaseUrl)||undefined,pages:typeof e.pages==='number'&&Number.isSafeInteger(e.pages)&&e.pages>0&&e.pages<=100000?e.pages:undefined});
   if(result.editions.length>=20)break;
  }
 }
 return result;
}
export function resolveBookId(segment:string){try{return safeRecordId(decodeURIComponent(segment));}catch{return '';}}
