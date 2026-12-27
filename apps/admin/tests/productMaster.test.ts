import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createProductMaster,saveProduct,setProductActive} from '../src/features/billing/productMaster.ts';
import {isVectorSafe,printable} from '../src/features/billing/vectorDocumentPdf.ts';
const at='2026-11-30T09:00:00Z';
test('catalogue edits retain immutable prior reference and archive prevents duplicate code',()=>{const a=createProductMaster(),old=a.products[0];let b=saveProduct(a,{...old,offerPaise:80000},old.code,at);assert.equal(a.products[0].offerPaise,99900);assert.equal(b.history[0].previous?.offerPaise,99900);assert.equal(b.products[0].offerPaise,80000);assert.throws(()=>saveProduct(b,{...old,code:'NEW'},old.code,at));b=setProductActive(b,old.code,false,at);assert.equal(b.products[0].active,false);assert.throws(()=>saveProduct(b,old,null,at));assert.equal(setProductActive(b,old.code,true,at).products[0].revision,4)});
test('vector uses printable Latin and preserves Unicode fallback',()=>{const d={title:'Invoice',id:'DEMO-X',author:'Sample',book:'Book',date:'Draft',rows:[{label:'Price',value:'₹10 × 2'}],total:{label:'Total',value:'INR 20'},notes:[]};assert.equal(isVectorSafe(d),true);assert.equal(printable('₹10 × 2'),'INR 10 x 2');assert.equal(isVectorSafe({...d,author:'पुस्तक'}),false)});
