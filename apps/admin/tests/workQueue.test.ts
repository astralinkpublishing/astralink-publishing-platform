import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoCrm} from '../src/features/authors/crmModel.ts';
import {createDemoProjects,addTask,updateTask,simulateProofDecision} from '../src/features/projects/projectModel.ts';
import {createDemoAgreements,addAgreement,issueDemoInvitation} from '../src/features/agreements/agreementModel.ts';
import {createDemoBilling,recordReceipt} from '../src/features/billing/ledgerModel.ts';
import {createDemoOps} from '../src/features/books/distributionModel.ts';
import {createDemoRoyalties,settleRoyalty} from '../src/features/royalties/royaltyModel.ts';
import {createDemoSupport,updateTicket} from '../src/features/support/supportModel.ts';
import {deriveWorkQueue,dashboardSummary,businessDate} from '../src/features/dashboard/workQueue.ts';
const now=new Date('2026-11-30T19:00:00Z'),at=now.toISOString();
const seed=()=>({crm:createDemoCrm(),projects:createDemoProjects(),agreements:createDemoAgreements(),billing:createDemoBilling(),ops:createDemoOps(),royalties:createDemoRoyalties(),support:createDemoSupport()});
test('IST date and stable unique queue keys, no duplicate records across repeated derivation',()=>{
 const s=seed(),q=deriveWorkQueue(s,now);
 assert.equal(businessDate(now),'2026-12-01');assert.equal(q.length,new Set(q.map(a=>a.id)).size);assert.deepEqual(q,deriveWorkQueue(s,now));
 assert.equal(q.find(a=>a.id.startsWith('proof:'))?.priority,'waiting');
 assert.equal(q.find(a=>a.id.startsWith('proof:'))?.tab,'proofs');
 assert.equal(dashboardSummary(s,q).outstanding,700000);
});
test('task deadlines and priority sorting; completing task removes recommendation',()=>{
 const s=seed();s.projects=addTask(s.projects,'DEMO-P01',{kind:'editing',assignee:'Demo',due:'2026-11-30',versionId:null},at);s.projects=addTask(s.projects,'DEMO-P01',{kind:'proofreading',assignee:'Demo',due:'2026-12-01',versionId:null},at);
 const task=s.projects[0].tasks.at(-2)!;const q=deriveWorkQueue(s,now);
 assert.equal(q.find(a=>a.id.endsWith(task.id))?.priority,'overdue');assert.equal(q[0].priority,'overdue');
 s.projects=updateTask(s.projects,'DEMO-P01',task.id,'completed',at);assert.equal(deriveWorkQueue(s,now).some(a=>a.id.endsWith(task.id)),false);
});
test('settlement, approval and ticket resolution remove stale work; invitations are waiting not actionable',()=>{
 const s=seed(),p=s.projects[0];s.billing=recordReceipt(s.billing,'DEMO-INV-001',{amount:700000,reference:'DEMO-COMPLETE',confirmed:true},at);
 s.royalties=settleRoyalty(s.royalties,'DEMO-R01','DEMO-ROY-PAY',true,at);
 s.support=updateTicket(s.support,'DEMO-S01',1,{state:'resolved',text:'Demo resolved'},at);
 s.projects=simulateProofDecision(s.projects,p.id,p.proofs[0].versionId,'approved_demo',at);
 s.agreements=addAgreement(s.agreements,p,'Demo scope',at);s.agreements=issueDemoInvitation(s.agreements,p,s.agreements[0].id,at);
 const q=deriveWorkQueue(s,now);assert.equal(q.some(a=>['billing','royalties','support'].includes(a.module)),false);assert.equal(q.some(a=>a.id.startsWith('proof:')),false);
 assert.equal(q.find(a=>a.id==='agreement:'+p.id)?.priority,'waiting');assert.equal(dashboardSummary(s,q).outstanding,0);
});
