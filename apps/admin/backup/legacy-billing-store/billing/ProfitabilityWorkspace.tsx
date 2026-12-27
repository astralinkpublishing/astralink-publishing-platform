import {useState} from 'react';
import {money} from '../../domain/workspace';
import type {BillingState} from './ledgerModel';
import type {ExpenseState} from './expenseModel';
import type {RoyaltyState} from '../royalties/royaltyModel';
import type {ProjectState,AuthorRef} from '../projects/projectModel';
import {profitability} from './profitabilityModel';
export default function ProfitabilityWorkspace({billing,expenses,royalties,projects,authors}:{billing:BillingState;expenses:ExpenseState;royalties:RoyaltyState;projects:ProjectState;authors:AuthorRef[]}){
 const [group,setGroup]=useState<'book'|'author'>('book'),[filter,setFilter]=useState('');
 const p=profitability(billing,expenses,royalties,projects,authors);
 const rows=(group==='book'?p.bookRows.map(x=>({id:x.projectId,label:x.title,sub:x.author,m:x.metrics})):p.authorRows.map(x=>({id:x.authorId,label:x.author,sub:x.authorId,m:x.metrics}))).filter(x=>(x.label+' '+x.sub).toLowerCase().includes(filter.trim().toLowerCase()));
 const t=p.totals;
 return <div className="detail-body invoice-designer"><div><h3>Publishing profitability</h3><p className="notice">All-time synthetic operational snapshot, not an accounting P&amp;L. Invoice totals may include GST; marketplace revenue, full tax evidence, inventory valuation, accruals and other accounting adjustments are missing. Royalty amounts are author obligations, not publisher revenue.</p></div>
 {p.issues>0?<p role="alert">Incomplete or inconsistent project links ({p.issues}). Totals withheld until reviewed.</p>:<>
 <div className="project-summary">{[['Net recorded billing',t.netBilled],['Author receipts (net)',t.received],['Author receivable',t.receivable],['Direct recorded costs',t.directCosts],['Business overhead',p.overhead.cost],['Vendor payable',t.vendorDue+p.overhead.due],['Royalty payable',t.royaltyDue],['Tracked net cash movement',p.trackedCashGap]].map(([label,n])=><div key={label}><small>{label}</small><strong>{money(Number(n))}</strong></div>)}</div>
 <section className="agreement-snapshot"><h3>Recorded billing less recorded costs</h3><strong data-testid="billing-cost-gap">{money(p.billingCostGap)}</strong><p className="muted">Net billed less direct expenses and overhead. Excludes royalty obligations and missing marketplace income; not gross or net profit. Tracked net cash subtracts recorded vendor payments and paid royalties from net author receipts; excludes unrecorded bank movements and opening balances.</p></section>
 <div className="crm-tabs project-tabs"><button aria-pressed={group==='book'} onClick={()=>{setGroup('book');setFilter('')}}>By book / project</button><button aria-pressed={group==='author'} onClick={()=>{setGroup('author');setFilter('')}}>By author</button></div>
 <label className="project-field">Search profitability records<input value={filter} onChange={e=>setFilter(e.target.value)}/></label>
 <div className="table-scroll"><table><thead><tr><th>{group==='book'?'Book / project':'Author'}</th><th className="number">Net billed</th><th className="number">Net received</th><th className="number">Receivable</th><th className="number">Direct costs</th><th className="number">Vendor due</th><th className="number">Royalty due</th><th className="number">Billing less direct cost</th></tr></thead><tbody>{rows.map(x=><tr key={x.id}><td>{x.label}<small className="due-label">{x.sub}</small></td>{[x.m.netBilled,x.m.received,x.m.receivable,x.m.directCosts,x.m.vendorDue,x.m.royaltyDue,x.m.netBilled-x.m.directCosts].map((n,i)=><td key={i} className="number">{money(n)}</td>)}</tr>)}</tbody></table>{!rows.length&&<p className="empty">No matching demo projects.</p>}</div>
 <p className="muted">Overhead is not allocated to authors or books. Multiple editions and copy orders are grouped by project ID, never by book title. Search only filters table rows; summary cards remain all-project totals.</p>
 <section className="agreement-snapshot"><h3>Accounting P&amp;L readiness</h3><p><strong>Not ready for statutory or management P&amp;L</strong></p><p>Requires verified net-of-tax sales and publishing revenue, marketplace statements, cost of goods sold, royalty accounting, overhead allocation policy and financial close controls.</p></section>
 </>}
 </div>
}
