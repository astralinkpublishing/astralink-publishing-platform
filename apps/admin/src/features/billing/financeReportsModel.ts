import type {BillingState} from './ledgerModel';
import type {ExpenseState} from './expenseModel';
export type Direction='in'|'out';
export type CashMovement={id:string;reference:string;amount:number;direction:Direction;at:string;description:string};
export type StatementRow={id:string;reference:string;amount:number;direction:Direction};
export function indiaMonth(at:string){const d=new Date(at);if(!Number.isFinite(d.valueOf()))throw Error('Invalid timestamp.');return new Date(d.valueOf()+330*60000).toISOString().slice(0,7)}
export function validMonth(month:string){return /^\d{4}-(0[1-9]|1[0-2])$/.test(month)}
export function cashMovements(b:BillingState,e:ExpenseState):CashMovement[]{
 return [...b.entries.flatMap(x=>{
  if(x.kind!=='receipt'&&x.kind!=='refund')return [];
  // A fully reversed erroneous receipt is not a real cash movement.
  if(x.kind==='receipt'&&b.entries.some(y=>y.kind==='receipt_reversal'&&y.sourceEntryId===x.id))return [];
  return [{id:x.id,reference:x.reference,amount:x.amount,direction:(x.kind==='receipt'?'in':'out') as Direction,at:x.at,description:x.kind==='receipt'?'Author receipt':'Author refund'}];
 }),...e.payments.map(p=>({id:p.id,reference:p.reference,amount:p.amount,direction:'out' as const,at:p.at,description:'Vendor payment'}))];
}
export function monthReport(b:BillingState,e:ExpenseState,month:string){
 if(!validMonth(month))throw Error('Choose a valid report month.');
 const invoices=b.invoices.filter(i=>indiaMonth(i.issuedAt)===month);
 const costs=e.expenses.filter(x=>x.date.slice(0,7)===month);
 const movements=cashMovements(b,e).filter(x=>indiaMonth(x.at)===month);
 const credits=b.entries.filter(x=>x.kind==='credit_adjustment'&&indiaMonth(x.at)===month);
 const sum=(xs:{amount:number}[])=>xs.reduce((n,x)=>n+x.amount,0);
 return {invoices,costs,movements,credits,grossInvoiced:sum(invoices),recordedCredits:sum(credits),activeCosts:sum(costs.filter(x=>!x.voidedAt)),cashIn:sum(movements.filter(x=>x.direction==='in')),cashOut:sum(movements.filter(x=>x.direction==='out')),missingTaxSnapshots:invoices.length+costs.filter(x=>!x.voidedAt).length,filingReady:false as const};
}
export function addStatementRow(rows:StatementRow[],input:Omit<StatementRow,'id'>):StatementRow[]{
 const reference=input.reference.trim();if(!reference||reference.length>100||!Number.isSafeInteger(input.amount)||input.amount<=0||input.amount>99999999999||!['in','out'].includes(input.direction))throw Error('Enter a valid invented bank reference, amount and direction.');
 if(rows.length>=500)throw Error('Maximum 500 sample rows.');
 return [...rows,{...input,reference,id:'DEMO-BANK-'+String(rows.length+1).padStart(3,'0')}];
}
const sameRef=(a:string,b:string)=>a.trim().toLowerCase()===b.trim().toLowerCase();
const same=(a:StatementRow,b:CashMovement)=>sameRef(a.reference,b.reference)&&a.amount===b.amount&&a.direction===b.direction;
export function reconcile(rows:StatementRow[],movements:CashMovement[]){
 const matches=rows.map(row=>{
  const exact=movements.filter(m=>same(row,m));
  const duplicates=rows.filter(other=>other.id!==row.id&&sameRef(other.reference,row.reference)&&other.amount===row.amount&&other.direction===row.direction);
  const status=duplicates.length||exact.length>1?'Ambiguous':exact.length===1?'Exact candidate':movements.some(m=>sameRef(row.reference,m.reference))?'Amount/direction mismatch':'No ledger match';
  return {row,status,candidate:status==='Exact candidate'?exact[0]:null};
 });
 const matched=new Set(matches.flatMap(x=>x.candidate?[x.candidate.id]:[]));
 return {matches,unmatched:movements.filter(m=>!matched.has(m.id))};
}
