import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTransactionalFirestoreAdapter} from '../server/foundation/transactions.mjs';
import {createCentralIdentityService} from '../server/author-identity/repository.mjs';
import {createProjectWorkflow} from '../server/ppms/workflow.mjs';

test('manual book creation links only the selected active author and tolerates retries', async () => {
  const staff = {uid:'manager',role:'admin',emailVerified:true,tokenExpiresAtMs:Date.now()+3600000};
  const writer = (uid:string) => ({...staff,uid,role:'author',authorId:'author-'+uid});
  const seed: Record<string,unknown> = {};
  for (const uid of ['one','two','inactive']) {
    const {authorId} = writer(uid);
    seed['crm_authors/'+authorId] = {name:uid};
    seed['author_identity_mappings/'+authorId] = {firebaseUidVerified:true,firebaseUid:uid};
    seed['author_accounts/'+uid] = {authorId,firebaseUid:uid,status:'active',roles:['author'],authorizedProjectIds:[],authorWorkspaceEligible:uid!=='inactive'};
    seed['author_uid_links/'+uid] = {authorId,status:'active'};
  }
  const db = createTransactionalFirestoreAdapter(seed);
  const workflow = createProjectWorkflow({db});
  const portal = createCentralIdentityService({db});
  const input = {authorId:'author-one',title:'First book',plan:'Infinity',target:''};
  await assert.rejects(workflow.createProject(writer('one'),input,'not-admin'));
  await assert.rejects(workflow.createProject(staff,{...input,authorId:'author-inactive'},'inactive'));
  const project = await workflow.createProject(staff,input,'manual-project-one');
  assert.equal((await workflow.createProject(staff,input,'manual-project-one')).id,project.id);
  const own = await portal.getAuthorPortalWorkspace(writer('one'));
  assert.deepEqual(own.projects.map(row=>row.title),[input.title]);
  assert.deepEqual((await portal.getAuthorPortalWorkspace(writer('two'))).projects,[]);
  await assert.rejects(portal.getAuthorPortalProject(writer('two'),project.id));
});
