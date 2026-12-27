import {createTransport,pathId,type Fetcher} from './transport';
import {IntegrationError,parseVersionedCatalogue,unwrap,session,addresses,orders,order,shipments,verifiedCart,invalid} from './contracts';
import type {CentralAccountGateway} from '../customerAccount';
import type {CentralCommerceGateway,VerifiedCart} from '../shopping';
// Only public catalogue is selectable in the storefront. Private adapters are not instantiated by UI.
// Read adapters are available for future audited integration; all mutations remain hard-disabled.
const disabled=async():Promise<never>=>{throw new IntegrationError('disconnected');};
export function createCatalogueAdapter(origin:string,fetcher?:Fetcher,allowLoopback=false){
 const t=createTransport({origin,access:'public',fetcher,allowLoopback});
 return {load:async(signal?:AbortSignal)=>parseVersionedCatalogue(await t.json('/catalogue',undefined,signal))};
}
export function createPrivateReadAdapters(origin:string,options:{mode:'disconnected'|'reviewed-read-only';fetcher?:Fetcher}){
 // A future activation must explicitly review the session/ownership implementation. No env switch for private access.
 const t=createTransport({origin,access:'private-read',fetcher:options.fetcher});
 const guard=()=>{if(options.mode!=='reviewed-read-only'||typeof window!=='undefined'&&window.location.origin!==origin)throw new IntegrationError('disconnected');};
 const read=async(path:string,params?:URLSearchParams,signal?:AbortSignal)=>{guard();return unwrap(await t.json(path,params,signal));};
 const account:CentralAccountGateway={
  session:async signal=>{if(options.mode==='disconnected')return {kind:'disconnected'};try{return session(await read('/account/session',undefined,signal));}catch(e){if(e instanceof IntegrationError&&e.code==='unauthenticated')return {kind:'signed-out'};throw e;}},
  listAddresses:async signal=>addresses(await read('/account/addresses',undefined,signal)),
  listBookOrders:async(cursor,signal)=>{if(cursor!==undefined&&cursor.length>512)return invalid();return orders(await read('/account/orders',cursor?new URLSearchParams({cursor}):undefined,signal));},
  getBookOrder:async(id,signal)=>{const result=order(await read('/account/orders/'+pathId(id),undefined,signal));if(result.id!==id)return invalid();return result;},
  getShipments:async(id,signal)=>shipments(await read('/account/orders/'+pathId(id)+'/shipments',undefined,signal),id),
  downloadInvoice:async(id,signal)=>{guard();return t.pdf('/account/orders/'+pathId(id)+'/invoice',signal);},
  updateProfile:disabled,saveAddress:disabled,removeAddress:disabled,signOut:disabled
 };
 const commerce:CentralCommerceGateway & {getCart(id:string,signal?:AbortSignal):Promise<VerifiedCart>}={
  getCart:async(id,signal)=>{const result=verifiedCart(await read('/carts/'+pathId(id),undefined,signal));if(result.cartId!==id||Date.parse(result.expiresAt)<=Date.now())return invalid();return result;},
  createCart:disabled,quoteDelivery:disabled,createPaymentSession:disabled
 };
 return {account,commerce};
}
