import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoProjects} from '../src/features/projects/projectModel.ts';
import {createDemoBilling,issueCopyOrderInvoice,recordReceipt} from '../src/features/billing/ledgerModel.ts';
import {createDemoOps,copyOrders,addIncluded,addPrintRun,advancePrint,availableStock,packCopies,orderProgress,shipCopies,advanceShipment,saveCatalogue,releaseCatalogue,publicCatalogue,withdrawCatalogue,authorFulfillment} from '../src/features/books/distributionModel.ts';
const at='2026-11-30T12:00:00Z',projects=createDemoProjects(),p=projects[1],ed=p.editions[0].id;
test('included and paid copies remain separate; invoice settlement required, no duplicate order',()=>{
 let s=addIncluded(createDemoOps(),p,ed,10,'DEMO-AG-REVIEW');assert.throws(()=>addIncluded(s,p,ed,10,'duplicate'));
 let b=issueCopyOrderInvoice(createDemoBilling(),p,{editionId:ed,reference:'COPY-1',quantity:20,unitPrice:10000,shipping:0,dueDate:''},at);
 const invoice=b.invoices.at(-1)!,order=invoice.copyOrder!;
 assert.equal(copyOrders(s,b).length,2);assert.equal(copyOrders(s,b)[1].id,order.id);
 s=addPrintRun(s,p,ed,30,true,at);const run=s.runs[0].id;for(let i=0;i<3;i++)s=advancePrint(s,p,run,at);
 assert.throws(()=>packCopies(s,b,p,order.id,run,10,at));
 b=recordReceipt(b,invoice.id,{amount:invoice.amount,reference:'COPY-PAY',confirmed:true},at);
 s=packCopies(s,b,p,order.id,run,12,at);assert.equal(availableStock(s,s.runs[0]),18);
 assert.throws(()=>packCopies(s,b,p,order.id,run,9,at));s=packCopies(s,b,p,s.included[0].id,run,10,at);
 s=shipCopies(s,b,p,s.shipments[0].id,'Demo courier','DEMO-TRACK-01',at);
 assert.throws(()=>shipCopies(s,b,p,s.shipments[1].id,'Demo courier','demo-track-01',at));
 s=advanceShipment(s,p,s.shipments[0].id,at);s=advanceShipment(s,p,s.shipments[0].id,at);
 const o=copyOrders(s,b).find(o=>o.id===order.id)!;assert.equal(orderProgress(s,o).delivered,12);assert.equal(orderProgress(s,o).remaining,8);
 assert.deepEqual(authorFulfillment(s,b,p,'wrong'),[]);assert.equal(authorFulfillment(s,b,p,p.authorId).length,2);
});
test('new print run requires current demo proof evidence and manual confirmation',()=>{
 assert.throws(()=>addPrintRun(createDemoOps(),projects[0],projects[0].editions[0].id,20,true,at));
 assert.throws(()=>addPrintRun(createDemoOps(),p,ed,20,false,at));
});
test('catalogue explicit release and allowlisted public projection; withdrawal',()=>{
 const author={id:p.authorId,name:'Sample author B'};let s=saveCatalogue(createDemoOps(),p,author,ed,'Demo description','https://example.com/book',at);
 assert.deepEqual(publicCatalogue(s,projects),[]);assert.throws(()=>releaseCatalogue(s,p,ed,false,at));
 s=releaseCatalogue(s,p,ed,true,at);const view=publicCatalogue(s,projects);assert.equal(view.length,1);assert.deepEqual(Object.keys(view[0]).sort(),['authorName','description','format','language','purchaseUrl','title'].sort());
 assert.throws(()=>saveCatalogue(s,p,author,ed,'Demo','javascript:alert(1)',at));s=withdrawCatalogue(s,p,ed,at);assert.deepEqual(publicCatalogue(s,projects),[]);
});
