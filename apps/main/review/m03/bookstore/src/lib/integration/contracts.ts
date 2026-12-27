import {parsePublicCatalogue,type PublicCatalogue} from '../publicCatalogueProjection';
import {safeRecordId} from '../productMetadata';
import type {CustomerProfile,CustomerSession,SavedAddress,BookOrder,Shipment} from '../customerAccount';
import type {VerifiedCart} from '../shopping';

export const API_VERSION=1 as const;
export const API_PREFIX='/api/bookstore/v1';
export type IntegrationErrorCode='disconnected'|'unauthenticated'|'forbidden'|'not_found'|'conflict'|'rate_limited'|'unavailable'|'invalid_response'|'aborted';
export class IntegrationError extends Error{
 constructor(public readonly code:IntegrationErrorCode){super('Bookstore integration: '+code);this.name='IntegrationError';}
}
export function invalid():never{throw new IntegrationError('invalid_response');}
export function object(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))return invalid();return v as Record<string,unknown>;}
const str=(v:unknown,max=200)=>typeof v==='string'&&v.length<=max?v:invalid();
const opt=(v:unknown,max=200)=>v===undefined||v===null?undefined:str(v,max);
const identifier=(v:unknown)=>safeRecordId(v)||invalid();
const int=(v:unknown,max=999999999999)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max?v:invalid();
const bool=(v:unknown)=>typeof v==='boolean'?v:invalid();
const array=(v:unknown,max=100)=>Array.isArray(v)&&v.length<=max?v:invalid();
const date=(v:unknown)=>{const s=str(v,40);return /^\d{4}-\d{2}-\d{2}T/.test(s)&&Number.isFinite(Date.parse(s))?s:invalid();};
const choice=<T extends string>(v:unknown,allowed:readonly T[]):T=>typeof v==='string'&&allowed.includes(v as T)?v as T:invalid();
export function unwrap(value:unknown):unknown{const r=object(value);if(r.version!==API_VERSION||r.channel!=='bookstore'||!Object.hasOwn(r,'data'))return invalid();return r.data;}
export function parseVersionedCatalogue(value:unknown):PublicCatalogue{
 const r=object(unwrap(value));
 if(r.published!==true||!safeRecordId(r.revision)||!Array.isArray(r.books)||!Array.isArray(r.authors)||r.books.length>10000||r.authors.length>10000)return invalid();
 // Unlike the legacy projection, v1 requires an explicit publication marker on every record.
 const books=r.books.filter(v=>{const x=object(v);return x.published===true&&!x.archivedAt;});
 const authors=r.authors.filter(v=>{const x=object(v);return x.published===true&&x.showOnOurAuthors!==false&&!x.archivedAt;});
 const out=parsePublicCatalogue({books,authors,homepage:r.homepage});
 const seen=new Set<string>(),variants=new Set<string>();
 for(const b of out.books){if(seen.has(b.id))return invalid();seen.add(b.id);for(const e of b.editions??[]){if(e.medusaVariantId){if(variants.has(e.medusaVariantId))return invalid();variants.add(e.medusaVariantId);}}}
 const authorIds=new Set<string>();for(const a of out.authors){if(!safeRecordId(a.id)||authorIds.has(a.id))return invalid();authorIds.add(a.id);}
 return out;
}
export function profile(v:unknown):CustomerProfile{const r=object(v);return {name:str(r.name),email:opt(r.email,254),phone:opt(r.phone,40)};}
export function session(v:unknown):CustomerSession{const r=object(v);return r.kind==='signed-out'?{kind:'signed-out'}:r.kind==='authenticated'?{kind:'authenticated',profile:profile(r.profile)}:invalid();}
export function addresses(v:unknown):SavedAddress[]{return array(v,50).map(v=>{const r=object(v);return {id:identifier(r.id),name:str(r.name),phone:str(r.phone,40),email:str(r.email,254),line1:str(r.line1,300),line2:str(r.line2,300),city:str(r.city),state:str(r.state),postalCode:str(r.postalCode,20),country:choice(r.country,['IN']),isDefault:bool(r.isDefault)};});}
export function order(v:unknown):BookOrder{
 const r=object(v);return {id:identifier(r.id),displayId:str(r.displayId,100),createdAt:date(r.createdAt),currency:choice(r.currency,['INR']),totalMinor:int(r.totalMinor),paymentStatus:choice(r.paymentStatus,['pending','paid','failed','refunded','unknown']),fulfilmentStatus:choice(r.fulfilmentStatus,['unfulfilled','processing','shipped','delivered','cancelled','unknown']),items:array(r.items,100).map(v=>{const i=object(v),quantity=int(i.quantity,10000);if(quantity===0)return invalid();return {bookId:identifier(i.bookId),editionId:identifier(i.editionId),title:str(i.title,300),format:opt(i.format,80),quantity};}),invoiceReady:bool(r.invoiceReady)};
}
export function orders(v:unknown){const r=object(v);return {orders:array(r.orders,100).map(order),nextCursor:opt(r.nextCursor,512)};}
export function shipments(v:unknown,orderId:string):Shipment[]{return array(v,50).map(v=>{const r=object(v);if(r.orderId!==orderId)return invalid();return {orderId,status:choice(r.status,['processing','shipped','delivered','unknown']),carrier:opt(r.carrier,120),trackingNumber:opt(r.trackingNumber,120),updatedAt:r.updatedAt===undefined?undefined:date(r.updatedAt)};});}
export function verifiedCart(v:unknown):VerifiedCart{const r=object(v);const result:VerifiedCart={cartId:identifier(r.cartId),currency:choice(r.currency,['INR']),subtotalMinor:int(r.subtotalMinor),shippingMinor:int(r.shippingMinor),taxMinor:int(r.taxMinor),discountMinor:int(r.discountMinor),totalMinor:int(r.totalMinor),expiresAt:date(r.expiresAt)};if(result.totalMinor!==result.subtotalMinor+result.shippingMinor+result.taxMinor-result.discountMinor)return invalid();return result;}
