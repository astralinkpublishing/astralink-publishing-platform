import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoProjects} from '../src/features/projects/projectModel.ts';
import {createDemoSupport,createTicket,updateTicket,simulateAuthorReply,authorSupportView,supportTotals,actionRequired} from '../src/features/support/supportModel.ts';
const at='2026-11-30T12:00:00Z',projects=createDemoProjects(),authors=[{id:'DEMO-A01',name:'Sample A'},{id:'DEMO-A02',name:'Sample B'}];
test('ticket creation binds existing author and owned project',()=>{
 const s=createDemoSupport(),input={authorId:'DEMO-A01',projectId:'DEMO-P01',subject:'Demo cover',category:'Manuscript or design' as const,priority:'high' as const,message:'Invented request',source:'manual_demo' as const};
 const n=createTicket(s,authors,projects,input,at);assert.equal(n.length,2);assert.equal(s.length,1);assert.equal(n[1].authorId,input.authorId);assert.notEqual(n[1].id,s[0].id);
 assert.throws(()=>createTicket(s,authors,projects,{...input,projectId:'DEMO-P02'},at));assert.throws(()=>createTicket(s,authors,projects,{...input,authorId:'unknown'},at));
});
test('private notes excluded and resolution requires a visible reply',()=>{
 let s=createDemoSupport();const id=s[0].id;
 s=updateTicket(s,id,1,{text:'Private example',internal:true},at);
 assert.equal(s[0].messages.length,2);assert.equal(authorSupportView(s,'DEMO-A02')[0].messages.length,1);
 assert.equal('events' in authorSupportView(s,'DEMO-A02')[0],false);
 assert.throws(()=>updateTicket(s,id,1,{text:'stale'},at));
 assert.throws(()=>updateTicket(s,id,2,{state:'resolved'},at));assert.throws(()=>updateTicket(s,id,2,{state:'resolved',text:'Hidden',internal:true},at));
 s=updateTicket(s,id,2,{state:'resolved',text:'Demo resolution'},at);
 assert.equal(supportTotals(s).needsReply,0);assert.equal(authorSupportView(s,'DEMO-A02')[0].messages.at(-1)!.text,'Demo resolution');
 assert.throws(()=>simulateAuthorReply(s,id,'DEMO-A02',3,'Reply',at));
 s=updateTicket(s,id,3,{state:'closed'},at);assert.throws(()=>updateTicket(s,id,4,{text:'Not allowed'},at));
});
test('author reply returns waiting ticket to action queue and owner scope enforced',()=>{
 let s=createDemoSupport();const id=s[0].id;
 s=updateTicket(s,id,1,{state:'awaiting_author',text:'Demo question'},at);assert.equal(actionRequired(s[0]),false);
 assert.throws(()=>simulateAuthorReply(s,id,'DEMO-A01',2,'Wrong owner',at));
 s=simulateAuthorReply(s,id,'DEMO-A02',2,'Demo answer',at);assert.equal(s[0].state,'in_progress');assert.equal(actionRequired(s[0]),true);
 assert.deepEqual(authorSupportView(s,'DEMO-A01'),[]);assert.deepEqual(authorSupportView(s,'DEMO-A02','DEMO-P01'),[]);assert.equal(authorSupportView(s,'DEMO-A02','DEMO-P02').length,1);
});
