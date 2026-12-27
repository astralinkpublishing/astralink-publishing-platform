import {useState} from 'react';
import type {FormEvent} from 'react';
import {money} from '../../domain/workspace';
import {parseRupees} from './ledgerModel';
import type {BillingState} from './ledgerModel';
import type {ExpenseState} from './expenseModel';
import {indiaMonth,validMonth,monthReport,addStatementRow,reconcile} from './financeReportsModel';
import type {StatementRow,Direction} from './financeReportsModel';
export default function FinanceReports({billing,expenses}:{billing:BillingState;expenses:ExpenseState}){
 const [month,setMonth]=useState(()=>indiaMonth(new Date().toISOString())),[rows,setRows]=useState<StatementRow[]>([]),[reference,setReference]=useState(''),[amount,setAmount]=useState(''),[direction,setDirection]=useState<Direction>('in'),[error,setError]=useState('');
 const report=validMonth(month)?monthReport(billing,expenses,month):null;
 const recon=report?reconcile(rows,report.movements):null;
 function add(e:FormEvent){e.preventDefault();setError('');try{setRows(addStatementRow(rows,{reference,amount:parseRupees(amount),direction}));setReference('');setAmount('')}catch(e){setError(e instanceof Error?e.message:'Invalid sample row.')}}
 return <div className="detail-body invoice-designer"><div><h3>Finance reports & reconciliation</h3><p className="notice">Synthetic review only. No GST filing, tax liability calculation, ITC, actual bank connection or confirmed reconciliation. Month uses India time for ledger events; voids and corrections reflect current session state, not historical close.</p></div>
 <label className="project-field">Report month<input type="month" value={month} onChange={e=>{setMonth(e.target.value);setRows([]);setError('')}}/></label>
 {!report||!recon?<p role="alert">Select a valid report month.</p>:<>
 <div className="project-summary">{[['Gross invoices',report.grossInvoiced],['Recorded credits',report.recordedCredits],['Recorded costs',report.activeCosts],['Cash received',report.cashIn],['Cash paid',report.cashOut]].map(([label,n])=><div key={label}><small>{label}</small><strong>{money(Number(n))}</strong></div>)}</div>
 <section className="agreement-snapshot"><h3>GST filing readiness</h3><p><strong>Not filing-ready</strong> · {report.missingTaxSnapshots} demo invoice / active expense records lack verified tax snapshots.</p><p>GSTR-1, GSTR-3B and HSN/SAC summaries are blocked until authoritative invoice tax lines, supplier documents, place of supply, document series and classification are verified. A zero tax amount is not assumed.</p><div className="table-scroll"><table><thead><tr><th>Record</th><th className="number">Recorded gross</th><th>GST evidence</th></tr></thead><tbody>{report.invoices.map(i=><tr key={i.id}><td>{i.id} · {i.title}</td><td className="number">{money(i.amount)}</td><td>Missing verified snapshot</td></tr>)}{report.costs.filter(e=>!e.voidedAt).map(e=><tr key={e.id}><td>{e.id} · {e.description}</td><td className="number">{money(e.amount)}</td><td>Missing supplier tax evidence</td></tr>)}</tbody></table></div></section>
 <h3>Sample bank reconciliation</h3><p className="muted">Add invented statement rows for this month. Exact candidates require matching reference, amount and direction; duplicates are ambiguous. Candidates are not posted or marked reconciled. Changing month clears sample rows.</p>
 <form className="crm-form" onSubmit={add}><label>Invented bank reference<input required maxLength={100} value={reference} onChange={e=>setReference(e.target.value)}/></label><label>Statement amount (₹)<input required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label><label>Statement direction<select value={direction} onChange={e=>setDirection(e.target.value as Direction)}><option value="in">Money received</option><option value="out">Money paid</option></select></label><button className="primary-button" type="submit">Add sample bank row</button></form>
 {error&&<p role="alert" className="crm-error">{error}</p>}
 <div className="table-scroll"><table><thead><tr><th>Statement reference</th><th>Direction</th><th className="number">Amount</th><th>Review status</th><th>Candidate</th></tr></thead><tbody>{recon.matches.map(x=><tr key={x.row.id}><td>{x.row.reference}<small className="due-label">{x.row.id}</small></td><td>{x.row.direction==='in'?'Received':'Paid'}</td><td className="number">{money(x.row.amount)}</td><td>{x.status}</td><td>{x.candidate?.id??'—'}</td></tr>)}</tbody></table>{!rows.length&&<p className="empty">No sample statement rows.</p>}</div>
 <button className="text-link" onClick={()=>{setRows([]);setError('')}}>Clear sample rows</button>
 <h3>Ledger movements without unique candidate ({recon.unmatched.length})</h3><div className="table-scroll"><table><thead><tr><th>Movement</th><th>Reference</th><th>Direction</th><th className="number">Amount</th></tr></thead><tbody>{recon.unmatched.map(m=><tr key={m.id}><td>{m.description}<small className="due-label">{m.id}</small></td><td>{m.reference}</td><td>{m.direction==='in'?'Received':'Paid'}</td><td className="number">{money(m.amount)}</td></tr>)}</tbody></table>{!recon.unmatched.length&&<p className="empty">No unmatched demo movements for this month.</p>}</div>
 </>}
 </div>
}
