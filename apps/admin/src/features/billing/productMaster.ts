import {legacyPresets} from './legacyProductMaster.ts';
export type ProductPreset={code:string;name:string;description:string;offerPaise:number;mrpPaise:number;classification:string;legacyRateBps:number;active:boolean;source:'legacy_reference'|'manual_demo';revision:number};
export type ProductMasterState={products:ProductPreset[];history:{code:string;at:string;previous:ProductPreset|null;next:ProductPreset}[]};
export type ProductInput=Pick<ProductPreset,'code'|'name'|'description'|'offerPaise'|'mrpPaise'|'classification'|'legacyRateBps'>;
export function createProductMaster():ProductMasterState{return {products:legacyPresets.filter(p=>p.code!=='AL-CUSTOM').map(p=>({...p,active:true,source:'legacy_reference',revision:1})),history:[]}}
function validate(input:ProductInput):ProductInput{
 const code=input.code.trim().toUpperCase(),name=input.name.trim(),description=input.description.trim(),classification=input.classification.trim();
 if(!/^[A-Z0-9_-]{1,40}$/.test(code)||code==='AL-CUSTOM'||!name||name.length>80||!description||description.length>160||!/^\d{4,8}$/.test(classification))throw Error('Check product code, name, description and example HSN/SAC.');
 if(!Number.isSafeInteger(input.offerPaise)||input.offerPaise<=0||input.offerPaise>99999999999||!Number.isSafeInteger(input.mrpPaise)||input.mrpPaise<input.offerPaise||input.mrpPaise>99999999999||!Number.isInteger(input.legacyRateBps)||input.legacyRateBps<0||input.legacyRateBps>10000)throw Error('Check offer, MRP (at least offer) and example GST rate.');
 return {...input,code,name,description,classification};
}
function time(at:string){if(!Number.isFinite(Date.parse(at)))throw Error('Invalid time.');return at}
export function saveProduct(s:ProductMasterState,input:ProductInput,editingCode:string|null,at:string):ProductMasterState{
 const v=validate(input),old=s.products.find(p=>p.code===v.code);
 if(editingCode!==null&&editingCode!==v.code)throw Error('Existing product code cannot change.');
 if(editingCode===null&&old)throw Error('Product code already exists (including archived products).');
 if(editingCode!==null&&!old)throw Error('Product no longer exists.');
 const next:ProductPreset={...v,source:'manual_demo',active:old?.active??true,revision:(old?.revision??0)+1};
 return {products:old?s.products.map(p=>p.code===v.code?next:p):[...s.products,next],history:[...s.history,{code:v.code,at:time(at),previous:old??null,next}]};
}
export function setProductActive(s:ProductMasterState,code:string,active:boolean,at:string):ProductMasterState{
 const old=s.products.find(p=>p.code===code);if(!old||old.active===active)throw Error('Product state did not change.');
 const next={...old,active,revision:old.revision+1};
 return {products:s.products.map(p=>p.code===code?next:p),history:[...s.history,{code,at:time(at),previous:old,next}]};
}
