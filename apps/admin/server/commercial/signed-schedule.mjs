import {conflict,todayIST,dateOnly} from './core.mjs';
export function deriveSignedSchedule(contract){
 const source=contract.paymentSchedule;
 if(!source||!['full','advance','installments','milestone'].includes(source.mode)||!Array.isArray(source.installments))throw conflict('Review the signed payment schedule first.');
 if(source.installments.length===0){
   if(source.mode!=='full'||source.summary!=='100% upon agreement execution')throw conflict('The signed schedule needs explicit dates and installment amounts. Contact the publisher for a reviewed amendment.');
   return {mode:'full',installments:[{label:'Full payment',milestone:'',dueDate:todayIST(new Date(contract.executedAt)),amountPaise:contract.amountMinor}]};
 }
 if(source.installments.length>24||(source.mode==='full'&&source.installments.length!==1))throw conflict('Review the signed installment structure.');
 const rows=source.installments.map(row=>{
   if(!row.dueDate||typeof row.label!=='string'||!row.label.trim()||row.label.length>120||typeof (row.trigger??'')!=='string'||(row.trigger??'').length>120||!Number.isSafeInteger(row.amountPaise)||row.amountPaise<=0)throw conflict('A signed milestone without an explicit due date needs separate authorized review.');
   return {label:row.label,milestone:row.trigger??'',dueDate:dateOnly(row.dueDate),amountPaise:row.amountPaise};
 });
 if(rows.reduce((sum,row)=>sum+row.amountPaise,0)!==contract.amountMinor)throw conflict('Signed installments do not match the agreement total.');
 return {mode:source.mode,installments:rows};
}
export function assertMatchesSignedSchedule(contract,input){
 const expected=deriveSignedSchedule(contract);
 const normalized=rows=>rows.map(row=>JSON.stringify([row.label,row.milestone??'',row.dueDate,row.amountPaise])).sort();
 if(input.mode!==expected.mode||!Array.isArray(input.installments)||JSON.stringify(normalized(input.installments))!==JSON.stringify(normalized(expected.installments)))throw conflict('The payment schedule must match the signed agreement. A change requires a separately authorized amendment.');
}
