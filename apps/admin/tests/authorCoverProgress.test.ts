import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectWithCoverProgress} from '../server/author-identity/portal-projections.mjs';

const project = {id:'book',authorId:'writer',milestones:{
  manuscript_review:{state:'approved'},cover_design:{state:'pending'},author_proof:{state:'pending'}
}};
const cover = {approvalStatus:'approved',approvedSlot:'option_1',approvedVersion:2,
  approvedFileId:'private-file',samples:{option_1:{fileId:'private-file',version:2}}};
const state = {projectId:'book',authorId:'writer',cover};
async function read(data:unknown) {
  return projectWithCoverProgress({getDoc:async (path:string)=>{
    assert.equal(path,'book_production_states/book');
    return {data:()=>data};
  }},project);
}

test('only the current author-approved cover counts, without modifying the workflow',async()=>{
  const view=await read(state);
  assert.deepEqual(view.milestones.map((s:{state:string})=>s.state),['approved','approved','pending']);
  assert.equal(project.milestones.cover_design.state,'pending');
  assert.ok(!JSON.stringify(view).includes('private-file'));
});

test('missing, unrelated, revised and unapproved covers remain pending',async()=>{
  for (const item of [undefined,{...state,authorId:'other'},{...state,projectId:'different'},
    ...[{approvedFileId:'old'},{approvedVersion:1},{approvalStatus:'changes_requested'},
      {approvedSlot:'option_2'}].map(patch=>({...state,cover:{...cover,...patch}}))]) {
    assert.equal((await read(item)).milestones[1].state,'pending');
  }
});

test('explicit workflow states take precedence without a production read',async()=>{
  for (const status of ['approved','changes_requested','not_required']) {
    const view=await projectWithCoverProgress({}, {...project,milestones:{cover_design:{state:status}}});
    assert.equal(view.milestones[0].state,status);
  }
});
