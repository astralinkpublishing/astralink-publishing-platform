import {invoiceBalance} from './ledgerModel.ts';
import {expenseTotals} from './expenseModel.ts';
import type {BillingState} from './ledgerModel';
import type {ExpenseState} from './expenseModel';
import type {RoyaltyState} from '../royalties/royaltyModel';
import type {ProjectState,AuthorRef} from '../projects/projectModel';
export type Metrics={gross:number;credits:number;netBilled:number;received:number;receivable:number;directCosts:number;vendorPaid:number;vendorDue:number;royaltyEarned:number;royaltyPaid:number;royaltyDue:number};
const zero=():Metrics=>({gross:0,credits:0,netBilled:0,received:0,receivable:0,directCosts:0,vendorPaid:0,vendorDue:0,royaltyEarned:0,royaltyPaid:0,royaltyDue:0});
function sum(rows:Metrics[]):Metrics{const t=zero();for(const row of rows)for(const key of Object.keys(t) as (keyof Metrics)[])t[key]+=row[key];return t}
export function profitability(b:BillingState,e:ExpenseState,r:RoyaltyState,projects:ProjectState,authors:AuthorRef[]){
 const ids=new Set(projects.map(p=>p.id));const bookRows=projects.map(p=>{
  const m=zero();for(const i of b.invoices.filter(i=>i.projectId===p.id)){const x=invoiceBalance(b,i);m.gross+=x.invoiced;m.credits+=x.credits;m.netBilled+=x.netInvoiced;m.received+=x.received;m.receivable+=x.due;}
  const costs=expenseTotals(e,p.id);m.directCosts=costs.cost;m.vendorPaid=costs.paid;m.vendorDue=costs.due;
  for(const s of r.statements.filter(s=>s.projectId===p.id)){m.royaltyEarned+=s.amount;if(s.status==='Paid')m.royaltyPaid+=s.amount;else m.royaltyDue+=s.amount;}
  return {projectId:p.id,bookId:p.bookId,title:p.title,authorId:p.authorId,author:authors.find(a=>a.id===p.authorId)?.name??p.authorId,metrics:m};
 });
 // Fail visibly for unlinked or inconsistent records; never silently allocate them.
 const orphanInvoices=b.invoices.filter(i=>!ids.has(i.projectId)||!projects.some(p=>p.id===i.projectId&&p.authorId===i.authorId&&p.bookId===i.bookId)).length;
 const orphanExpenses=e.expenses.filter(x=>x.projectId!==null&&!ids.has(x.projectId)).length;
 const orphanRoyalties=r.statements.filter(s=>!ids.has(s.projectId)||!projects.some(p=>p.id===s.projectId&&p.authorId===s.authorId&&p.bookId===s.bookId)).length;
 const issues=orphanInvoices+orphanExpenses+orphanRoyalties;
 const authorRows=[...new Set(bookRows.map(p=>p.authorId))].map(id=>({authorId:id,author:authors.find(a=>a.id===id)?.name??id,metrics:sum(bookRows.filter(p=>p.authorId===id).map(p=>p.metrics))}));
 const totals=sum(bookRows.map(p=>p.metrics)),overhead=expenseTotals(e,null);
 // A billing-cost comparison is NOT P&L: gross invoices can include tax and marketplace revenue is unknown.
 return {bookRows,authorRows,totals,overhead,issues,billingCostGap:totals.netBilled-totals.directCosts-overhead.cost,trackedCashGap:totals.received-totals.vendorPaid-overhead.paid-totals.royaltyPaid,profitReady:false as const};
}
