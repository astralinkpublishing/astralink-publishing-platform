export const billingSections=[
 {id:'invoices',label:'Invoices',group:'SALES'},
 {id:'editor',label:'Professional invoice editor',group:'SALES'},
 {id:'documents',label:'Billing documents',group:'SALES'},
 {id:'products',label:'Product & service master',group:'SALES'},
 {id:'ledger',label:'Transaction ledger',group:'FINANCE'},
 {id:'expenses',label:'Purchases & expenses',group:'FINANCE'},
 {id:'reports',label:'Finance reports',group:'FINANCE'},
 {id:'profitability',label:'Profitability',group:'FINANCE'},
 {id:'gst-register',label:'GST sales register',group:'TAX & CONFIGURATION'},
 {id:'gst',label:'GST preview',group:'TAX & CONFIGURATION'},
 {id:'designer',label:'Invoice designer',group:'TAX & CONFIGURATION'},
 {id:'publisher',label:'Publisher profile',group:'TAX & CONFIGURATION'},
 {id:'integration',label:'Integration readiness',group:'TAX & CONFIGURATION'},
] as const;
export type BillingSection=typeof billingSections[number]['id'];
export function billingSectionFromHash(hash:string):BillingSection{
 const parts=hash.replace(/^#\/?/,'').split('/');
 if(parts[0]!=='billing'||parts[1]!=='view')return 'invoices';
 return billingSections.find(x=>x.id===parts[2])?.id??'invoices';
}
export function billingSectionHash(section:BillingSection){return section==='invoices'?'#/billing':'#/billing/view/'+section}
