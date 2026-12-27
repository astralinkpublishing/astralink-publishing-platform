import {useState} from 'react';
import {reviewMapping,syntheticReview} from './integrationReview';
const gates=['Dependency lockfile and exact-head security audit','Approved staging project and scoped Firebase authorization','Canonical author / UID / agreement / project mapping','Historical invoice numbering, hidden documents and balance reconciliation','Verified tax treatment and immutable issued-document snapshots','Backup and isolated restore rehearsal','Authorized hosted smoke tests and rollback plan','Separate owner approval for production cutover'];
export default function IntegrationReadiness(){
 const [conflict,setConflict]=useState(true);const r=reviewMapping(syntheticReview(conflict));
 return <div className="detail-body invoice-designer"><div><h3>Finance integration readiness</h3><p className="notice"><strong>Production connection disabled.</strong> This is a synthetic mapping rehearsal only. No external requests, actual customer data, Firebase credentials, migration or financial writes.</p></div>
 <label className="project-field">Sample mapping scenario<select value={conflict?'conflict':'clean'} onChange={e=>setConflict(e.target.value==='conflict')}><option value="conflict">Duplicate invoice number (including hidden record)</option><option value="clean">Consistent sample mapping</option></select></label>
 <div className="project-summary">{[['Sample records',r.count],['Hidden records retained',r.hiddenCount],['Mapped candidates',r.mapped.length],['Review issues',r.issues.length]].map(([label,n])=><div key={label}><small>{label}</small><strong>{n}</strong></div>)}</div>
 <p role="status">{r.eligibleForFurtherReview?'Synthetic checks passed — further review required.':'Mapping blocked — resolve sample conflicts.'}</p>
 {r.issues.length>0&&<div className="table-scroll"><table><thead><tr><th>Sample row</th><th>Issue</th></tr></thead><tbody>{r.issues.map(i=><tr key={i.row+'-'+i.code}><td>{i.row}</td><td>{i.code.replaceAll('_',' ')}</td></tr>)}</tbody></table></div>}
 <section className="agreement-snapshot"><h3>Activation gates (not verified here)</h3>{gates.map(g=><p key={g}>Pending verification · {g}</p>)}</section><p className="muted">Passing the rehearsal never enables production. The original trusted invoice service retains invoice numbers and authoritative financial records. This preview cannot connect or activate services.</p></div>
}
