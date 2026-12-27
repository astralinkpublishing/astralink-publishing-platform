import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoProjects,addProject,addEdition,addVersion,selectFinal,requestProof,simulateProofDecision,pendingProofs,currentProofs,addTask,updateTask,projectRows} from '../src/features/projects/projectModel.ts';
const at='2026-11-30T12:00:00Z',authors=[{id:'DEMO-A01',name:'Sample author A'}];
test('project creation binds canonical demo author and rejects duplicate or missing author',()=>{
 const base=createDemoProjects();const next=addProject(base,authors,{authorId:'DEMO-A01',title:'New title',plan:'Elite',target:'2026-12-05'},at);
 assert.equal(base.length,3);assert.equal(next[3].authorId,'DEMO-A01');assert.equal(next[3].plan.name,'Elite');assert.equal(projectRows(next,authors)[3].name,'New title');
 assert.throws(()=>addProject(next,authors,{authorId:'DEMO-A01',title:'new title',plan:'Elite',target:''},at));assert.throws(()=>addProject(base,authors,{authorId:'missing',title:'Other',plan:'Elite',target:''},at));
});
test('versions retain history and invalidate old final manuscript',()=>{
 let s=createDemoProjects();s=addVersion(s,'DEMO-P01',{kind:'manuscript',editionId:null,name:'manuscript-v2.pdf'},at);assert.equal(s[0].finalManuscriptId,null);assert.equal(s[0].versions.length,3);
 assert.throws(()=>selectFinal(s,'DEMO-P01','DEMO-P01-V01',at));s=selectFinal(s,'DEMO-P01',s[0].versions[2].id,at);assert.equal(s[0].finalManuscriptId,s[0].versions[2].id);
});
test('proof is version and edition scoped; superseded decisions blocked',()=>{
 let s=createDemoProjects();const p=s[0],eid=p.editions[0].id,old=p.versions[1].id;
 assert.equal(pendingProofs(p).length,1);s=simulateProofDecision(s,p.id,old,'approved_demo',at);
 assert.throws(()=>simulateProofDecision(s,p.id,old,'changes_requested',at));
 s=addVersion(s,p.id,{kind:'front_cover',editionId:eid,name:'cover-v2.pdf'},at);
 assert.equal(currentProofs(s[0]).length,0);assert.equal(s[0].proofs.length,1);
 assert.throws(()=>requestProof(s,p.id,old,at));assert.throws(()=>addVersion(s,p.id,{kind:'interior',editionId:'foreign',name:'test.pdf'},at));
 s=requestProof(s,p.id,s[0].versions.at(-1)!.id,at);assert.equal(pendingProofs(s[0]).length,1);
});
test('editions and tasks validate and archived projects cannot change',()=>{
 let s=createDemoProjects();s=addEdition(s,'DEMO-P01',{format:'ebook',language:'English'},at);
 assert.equal(s[0].editions.length,2);assert.throws(()=>addEdition(s,'DEMO-P01',{format:'ebook',language:'English'},at));
 s=addTask(s,'DEMO-P01',{kind:'proofreading',assignee:'Demo editor',due:'2026-12-01',versionId:null},at);
 s=updateTask(s,'DEMO-P01',s[0].tasks.at(-1)!.id,'completed',at);assert.equal(s[0].tasks.at(-1)!.state,'completed');
 assert.throws(()=>addTask(s,'DEMO-P02',{kind:'editing',assignee:'Demo editor',due:'',versionId:null},at));
});
