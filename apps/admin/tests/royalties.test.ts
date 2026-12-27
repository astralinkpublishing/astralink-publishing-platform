import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoProjects} from '../src/features/projects/projectModel.ts';
import {createDemoRoyalties,calculateRoyalty,calculateCombinedRoyalty,createDetailedRoyaltyStatement,createStatement,markProcessing,settleRoyalty,reverseRoyalty,royaltyTotals,authorRoyaltyView,royaltyCsv} from '../src/features/royalties/royaltyModel.ts';
const p=createDemoProjects()[1],at='2026-11-30T12:00:00Z';
const input={editionId:p.editions[0].id,period:'2026-11',channel:'Amazon India' as const,reportRef:'=DEMO-REPORT',units:6,netRate:8500,reviewed:true};
test('reviewed net rates, integer paise and no extra percentage',()=>{
 assert.equal(calculateRoyalty(6,8500),51000);assert.equal(calculateRoyalty(4,2250),9000);assert.throws(()=>calculateRoyalty(1.5,100));assert.throws(()=>calculateRoyalty(2,-10));
 const s=createStatement(createDemoRoyalties(),p,input,at);assert.equal(s.statements[1].amount,51000);assert.equal(s.statements[1].authorId,p.authorId);assert.equal(royaltyTotals(s).earned,201000);
 assert.throws(()=>createStatement(s,p,input,at));assert.throws(()=>createStatement(s,p,{...input,period:'2026-13'},at));assert.throws(()=>createStatement(s,p,{...input,period:'2026-12',reviewed:false},at));
 assert.throws(()=>createStatement(s,createDemoProjects()[0],input,at));assert.ok(royaltyCsv(s).includes("'=DEMO-REPORT"));
});
test('settlement and reversal preserve historical amount and event chain',()=>{
 let s=createDemoRoyalties();s=markProcessing(s,'DEMO-R01');assert.equal(s.statements[0].status,'Processing');
 assert.throws(()=>settleRoyalty(s,'DEMO-R01','DEMO-PAYOUT',false,at));s=settleRoyalty(s,'DEMO-R01','DEMO-PAYOUT',true,at);assert.equal(royaltyTotals(s).paid,150000);assert.equal(royaltyTotals(s).pending,0);
 assert.throws(()=>settleRoyalty(s,'DEMO-R01','another',true,at));
 const prev=s.events[0].id;s=reverseRoyalty(s,'DEMO-R01','Incorrect demo receipt',at);assert.equal(s.events.length,2);assert.equal(s.events[1].previousEventId,prev);assert.equal(royaltyTotals(s).pending,150000);assert.equal(s.statements[0].amount,150000);
 assert.throws(()=>reverseRoyalty(s,'DEMO-R01','again',at));assert.throws(()=>settleRoyalty(s,'DEMO-R01','demo-payout',true,at));s=settleRoyalty(s,'DEMO-R01','DEMO-PAYOUT-2',true,at);assert.equal(s.events.length,3);
});
test('owner and project scope, no internal reference leakage',()=>{
 const s=settleRoyalty(createDemoRoyalties(),'DEMO-R01','INTERNAL-DEMO-REF',true,at);
 assert.deepEqual(authorRoyaltyView(s,'wrong',p.id),[]);assert.deepEqual(authorRoyaltyView(s,p.authorId,'wrong'),[]);
 const v=authorRoyaltyView(s,p.authorId,p.id)[0];assert.equal(v.amount,150000);assert.equal('reportRef' in v,false);assert.equal('reference' in v.settlements[0],false);
});
test('Phase 2 combined Paperback + eBook royalty calculator and paid UTR settlement recording',()=>{
 const combined=calculateCombinedRoyalty(10,8500,5,4000);
 assert.equal(combined.totalUnits,15);
 assert.equal(combined.paperbackAmount,85000);
 assert.equal(combined.ebookAmount,20000);
 assert.equal(combined.totalAmount,105000);
 // Paid status requires a UTR reference
 assert.throws(()=>createDetailedRoyaltyStatement(createDemoRoyalties(),p,{
  editionId:p.editions[0].id,
  period:'2026-12',
  channel:'Amazon India',
  reportRef:'AMZ-2026-12',
  paperbackQty:10,
  paperbackRate:8500,
  ebookQty:5,
  ebookRate:4000,
  plan:'Elite',
  royaltyRateLabel:'100% Net Profit',
  status:'Paid',
  reviewed:true,
 },at));
 const next=createDetailedRoyaltyStatement(createDemoRoyalties(),p,{
  editionId:p.editions[0].id,
  period:'2026-12',
  channel:'Amazon India',
  reportRef:'AMZ-2026-12',
  paperbackQty:10,
  paperbackRate:8500,
  ebookQty:5,
  ebookRate:4000,
  plan:'Elite',
  royaltyRateLabel:'100% Net Profit',
  status:'Paid',
  utrReference:'UTR-HDFC-998877',
  notes:'Q4 consolidated payout',
  reviewed:true,
 },at);
 const created=next.statements[next.statements.length-1];
 assert.equal(created.amount,105000);
 assert.equal(created.paperbackQty,10);
 assert.equal(created.ebookQty,5);
 assert.equal(created.utrReference,'UTR-HDFC-998877');
 assert.equal(next.events.length,1);
 assert.equal(next.events[0].reference,'UTR-HDFC-998877');
});
