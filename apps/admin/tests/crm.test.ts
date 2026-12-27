import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addLead, authorLinks, convertLead, createDemoCrm, formatPayoutSummary, needsFollowUp, reorderAuthorsByPosition, sortAuthorsByDisplayOrder, updateLead, upsertAuthorProfile } from '../src/features/authors/crmModel.ts';
const at='2026-11-30T12:00:00.000Z';
test('new enquiry gets unique id, preserves source and rejects duplicate',()=>{
 const original=createDemoCrm();const next=addLead(original,{name:'Sample author D',title:'Book D',followUp:'2026-12-01',note:'Demo'},at);
 assert.equal(original.leads.length,1);assert.equal(next.leads.length,2);assert.notEqual(next.leads[0].id,next.leads[1].id);
 assert.throws(()=>addLead(next,{name:'sample author d',title:'BOOK D',followUp:'',note:''},at));
 assert.throws(()=>addLead(original,{name:'D',title:'Book',followUp:'2026-02-30',note:''},at));
});
test('stage and follow-up changes retain events, due filter excludes future and closed',()=>{
 const original=createDemoCrm();const updated=updateLead(original,'DEMO-E01',{stage:'contacted',followUp:'2026-12-01',note:'Contacted'},at);
 assert.equal(updated.leads[0].events.length,2);assert.equal(original.leads[0].events.length,1);
 assert.equal(needsFollowUp(updated.leads[0],'2026-11-30'),false);assert.equal(needsFollowUp(updated.leads[0],'2026-12-01'),true);
 assert.throws(()=>updateLead(updated,'DEMO-E01',{stage:'converted',followUp:'',note:''},at));
 const closed=updateLead(updated,'DEMO-E01',{stage:'closed',followUp:'2026-12-01',note:'Closed'},at);
 assert.equal(needsFollowUp(closed.leads[0],'2026-12-02'),false);
});
test('conversion creates or explicitly links an author and prevents repeat conversion',()=>{
 const original=createDemoCrm();const next=convertLead(original,'DEMO-E01',null,at);
 assert.equal(next.authors.length,3);assert.equal(next.leads[0].authorId,next.authors[2].id);assert.equal(next.leads[0].stage,'converted');
 assert.equal(needsFollowUp(next.leads[0],'2026-11-30'),false);
 assert.throws(()=>convertLead(next,'DEMO-E01',null,at));
 assert.throws(()=>convertLead(original,'DEMO-E01','missing',at));
 const linked=convertLead(original,'DEMO-E01','DEMO-A01',at);assert.equal(linked.authors.length,2);assert.equal(linked.leads[0].authorId,'DEMO-A01');
 assert.deepEqual(authorLinks['DEMO-A01'].projects,['DEMO-P01','DEMO-P03']);
});
test('Phase 2 author profile upsert, bank/UPI payout summary, and display order reordering',()=>{
 let s=createDemoCrm();
 const created=upsertAuthorProfile(s,{
  name:'Dr. Kavita Sharma',
  penName:'Kavita S.',
  title:'Echoes of Jaipur',
  portalEmail:'Kavita.Sharma@Example.com',
  mobileNumber:'+91 98290 12345',
  plan:'Infinity',
  category:'Poetry',
  location:'Jaipur, Rajasthan',
  showOnOurAuthors:true,
  bankDetails:{
   payoutMethod:'both',
   accountHolderName:'Kavita Sharma',
   bankName:'HDFC Bank',
   accountNumber:'50100123456789',
   ifscCode:'hdfc0001234',
   accountType:'Savings',
   upiId:'kavita@okhdfcbank',
   upiVerified:true,
  },
 });
 s=created.state;
 assert.equal(created.author.portalEmail,'kavita.sharma@example.com');
 assert.equal(created.author.bankDetails?.ifscCode,'HDFC0001234');
 assert.equal(created.author.bankDetails?.upiVerified,true);
 assert.ok((created.author.payoutInfo??'').includes('HDFC Bank'));
 assert.ok(formatPayoutSummary(created.author.bankDetails).includes('UPI: kavita@okhdfcbank'));
 // Duplicate portal email across different author throws
 assert.throws(()=>upsertAuthorProfile(s,{name:'Other Author',title:'Another Book',portalEmail:'kavita.sharma@example.com'}));
 // Reorder newly created author to position #1
 const reordered=reorderAuthorsByPosition(s,created.author.id,1);
 const sorted=sortAuthorsByDisplayOrder(reordered.authors);
 assert.equal(sorted[0].id,created.author.id);
 assert.equal(sorted[0].displayOrder,1);
 assert.equal(sorted[1].displayOrder,2);
});
