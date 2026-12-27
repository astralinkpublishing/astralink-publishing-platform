import type { LegacyModuleId, RecordRow } from '../domain/workspace';
import { outstanding } from '../domain/workspace';

export const invoices = [
  { id: 'DEMO-INV-001', name: 'Sample author A', total: 1200000, received: 500000 },
  { id: 'DEMO-INV-002', name: 'Sample author B', total: 800000, received: 800000 },
];
export const rows: Record<Exclude<LegacyModuleId, 'dashboard' | 'settings'>, RecordRow[]> = {
  authors: [
    {id:'DEMO-A01',name:'Sample author A',detail:'The Quiet River',status:'Active',note:'Illustrative author profile. Author 360° editing and identity binding are planned for Phase 03.'},
    {id:'DEMO-A02',name:'Sample author B',detail:'Pages of Tomorrow',status:'Active',note:'Illustrative author with a published title.'},
    {id:'DEMO-E01',name:'Sample enquiry C',detail:'New manuscript enquiry',status:'Follow-up',note:'Illustrative enquiry; no real contact details.'},
  ],
  projects: [
    {id:'DEMO-P01',name:'The Quiet River',detail:'Sample author A · Infinity',status:'Awaiting approval',note:'Demo project; cover approval is the next action.'},
    {id:'DEMO-P02',name:'Pages of Tomorrow',detail:'Sample author B · Infinity',status:'Published',note:'Demo completed project; distribution records appear in Books.'},
    {id:'DEMO-P03',name:'Little Discoveries',detail:'Sample author A · Elite',status:'Editing',note:'Demo manuscript editing is in progress.'},
  ],
  agreements: [],
  billing: invoices.map(i=>({id:i.id,name:i.name,detail:'Publishing services',status:outstanding(i.total,i.received)?'Part paid':'Paid',amount:outstanding(i.total,i.received),note:'Illustrative outstanding balance only. No actual invoice or payment can be issued in this preview.'})),
  books: [
    {id:'DEMO-B01',name:'Pages of Tomorrow',detail:'Paperback · Sample author B',status:'Published',note:'Illustrative catalogue record. No real ISBN or listing URL.'},
    {id:'DEMO-B02',name:'The Quiet River',detail:'Paperback · Sample author A',status:'Pre-production',note:'Illustrative edition. Printing and dispatch are future phases.'},
  ],
  royalties: [
    {id:'DEMO-R01',name:'Pages of Tomorrow',detail:'Sample author B · Demo period',status:'Pending',amount:150000,note:'Illustrative settlement amount. No actual payout can be recorded.'},
  ],
  support: [
    {id:'DEMO-S01',name:'Copy delivery enquiry',detail:'Sample author B',status:'Open',note:'Illustrative support ticket. Messaging is not connected.'},
  ],
};
export const actions: {title:string; detail:string; module:LegacyModuleId; record:string; priority:string}[] = [
  {title:'Follow up with a new enquiry',detail:'Authors & CRM · Sample enquiry C',module:'authors',record:'DEMO-E01',priority:'Follow-up'},
  {title:'Review pending cover approval',detail:'The Quiet River · Publishing Projects',module:'projects',record:'DEMO-P01',priority:'Approval'},
  {title:'Check outstanding invoice',detail:'Sample author A · Billing & Payments',module:'billing',record:'DEMO-INV-001',priority:'Payment'},
  {title:'Reply to delivery enquiry',detail:'Sample author B · Author Support',module:'support',record:'DEMO-S01',priority:'Support'},
];
export const projectSteps = ['Agreement','Manuscript','Editing','Cover & interior','Author approval','ISBN & quality','Printing & distribution'] as const;
export const metrics = {
  enquiries: rows.authors.filter(r=>r.status==='Follow-up').length,
  activeProjects: rows.projects.filter(r=>r.status!=='Published').length,
  approvals: rows.projects.filter(r=>r.status==='Awaiting approval').length,
  due: invoices.reduce((sum,i)=>sum+outstanding(i.total,i.received),0),
};
