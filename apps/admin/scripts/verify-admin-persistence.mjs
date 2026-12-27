import {createAuthorIdentityApiHandler} from '../server/author-identity/apiHandler.mjs';
// Runs the actual browser serializers and Firestore SDK against the isolated demo project.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {writeFile, unlink} from 'node:fs/promises';
import {signInWithEmailAndPassword, signOut} from 'firebase/auth';
import {terminate} from 'firebase/firestore';
import {deleteApp} from 'firebase/app';
import {openPublishingEmulators} from '../server/foundation/firebase.mjs';

test('Admin records survive sign-in and only the assigned author sees shared royalties', async () => {
  const deps = openPublishingEmulators();
  const bundle = new URL('./.admin-client-' + process.pid + '.mjs', import.meta.url);
  let client;
  try {
    const result = await build({
      stdin: {resolveDir:process.cwd(), contents: `
        export * from './src/firebase/workspaceStore.ts';
        export {db,auth} from './src/firebase/firebase.ts';
        export {createDemoProjects} from './src/features/projects/projectModel.ts';
        export {addPrintRun,advancePrint,saveCatalogue,releaseCatalogue} from './src/features/books/distributionModel.ts';
        export {createDetailedRoyaltyStatement,publishStatementToAuthor} from './src/features/royalties/royaltyModel.ts';
        export {royaltyWrite,applyLedgerPatch} from './src/features/royalties/royaltyWrite.ts';
        export {createDemoCrm} from './src/features/authors/crmModel.ts';
        export {createTicket,updateTicket} from './src/features/support/supportModel.ts';
      `},
      bundle:true, write:false, packages:'external', platform:'node', format:'esm',
      define:{'import.meta.env':JSON.stringify({MODE:'ppms-emulator'}),'location.hostname':'"127.0.0.1"'},
    });
    await writeFile(bundle,result.outputFiles[0].contents);
    client = await import(bundle.href);
    const uid = 'test-admin-persistence', email = uid+'@example.test', password = 'synthetic-test-password';
    await deps.auth.createUser({uid,email,emailVerified:true,password});
    await deps.native.doc('admins/'+uid).set({active:true,role:'admin'});
    const login = () => signInWithEmailAndPassword(client.auth,email,password);
    await login();
    const load = client.loadPpmsWorkspaceFromFirestore;
    const initial = await load();
    const crm = {authors:[client.createDemoCrm().authors[0]],leads:[]};
    const known = initial.knownIds;
    await client.syncCrm(initial.crm,crm,known,uid);
    const edited = {...crm,authors:[{...crm.authors[0],name:'Edited test author'}]};
    await client.syncCrm(crm,edited,known,uid);
    await client.syncAgreementSettings(initial.agreementSettings,known,uid);
    const settings={...initial.agreementSettings,signatoryName:'Test desk'};
    await client.syncAgreementSettings(settings,known,uid);
    const revised={...settings,defaultTermsVersion:2,
      defaultTermsSections:[{id:'fixture',heading:'Emulator test',body:'Revised test terms'}]};
    await client.syncAgreementSettings(revised,known,uid,settings);
    // A signatory update from the older view must preserve the newer master terms.
    await client.syncAgreementSettings({...settings,signatoryName:'Revised desk'},known,uid,settings);
    const opened = client.createTicket([],crm.authors,[],{
      authorId:crm.authors[0].id, projectId:null, subject:'Test ticket', category:'General assistance',
      priority:'normal',message:'Test question',source:'manual_demo',
    },new Date().toISOString());
    await client.syncSupport([],opened,known,uid);
    const reply = client.updateTicket(opened,opened[0].id,1,{text:'Test reply',state:'resolved'},new Date().toISOString());
    await client.syncSupport(opened,reply,known,uid);
    const stale = client.updateTicket(opened,opened[0].id,1,{text:'Late reply'},new Date().toISOString());
    await assert.rejects(client.syncSupport(opened,stale,known,uid),/Ticket changed/);
    await assert.rejects(client.syncSupport([],opened,known,uid),/Ticket changed/);
    const project = client.createDemoProjects().find(row => row.id==='DEMO-P02');
    const author = client.createDemoCrm().authors.find(row=>row.id===project.authorId);
    const edition = project.editions[0].id;
    const at = new Date().toISOString();
    await client.syncCrm(edited,{...edited,authors:[...edited.authors,author]},known,uid);
    await client.syncProjects([], [project], known, uid);
    const changedProject = {...project,target:'2027-02-14'};
    await client.syncProjects([project],[changedProject],known,uid);
    const run = client.addPrintRun(initial.ops,project,edition,10,true,at);
    await client.syncOps(initial.ops,run,known,uid);
    const catalogue=client.saveCatalogue(run,project,author,edition,'Fixture description','https://example.test/book',at);
    const listed=client.releaseCatalogue(catalogue,project,edition,true,at);
    await client.syncOps(run,listed,known,uid);
    const progressed=client.advancePrint(listed,project,run.runs[0].id,at);
    await client.syncOps(listed,progressed,known,uid);
    const handler=createAuthorIdentityApiHandler(deps);
    const call=async (path,body)=>handler({method:body?'POST':'GET',url:'/api/v1/authors/'+author.id+'/'+path,
      headers:{authorization:'Bearer '+await client.auth.currentUser.getIdToken()},body});
    const draft={bookId:project.bookId,projectId:project.id,subtitle:'',description:'Fixture',categories:[],keywords:[],
      galleryUrls:[],seoTitle:'Title',seoDescription:'',storefrontVisible:false,shippingWeightGrams:200,shippingClass:'standard',
      publisher:'Test',pageCount:80,dimensions:'A5',editions:{[edition]:{editionId:edition,available:true,mrpPaise:32000,sellingPricePaise:30000}},channels:{}};
    const route='listing-drafts/'+project.id;
    const writeDraft=await call(route,{draft,revision:0});
    assert.equal(writeDraft.status,200,JSON.stringify(writeDraft.body));
    assert.equal((await call(route,{draft,revision:0})).status,409);
    const base={statements:[],events:[]};
    const proposed=client.createDetailedRoyaltyStatement(base,project,{period:'2026-10',channel:'Amazon India',
      editionId:edition,reportRef:'test sales',paperbackQty:3,paperbackRate:1200,ebookQty:0,ebookRate:0,
      status:'Pending',reviewed:true,publishToAuthor:false},at);
    const request=client.royaltyWrite(base,proposed).body;
    const created=await call('royalties',request);
    assert.equal(created.status,200,JSON.stringify(created.body));
    const ledger=client.applyLedgerPatch(base,created.body);
    const row=ledger.statements[0];
    assert.equal(row.amount,3600);
    assert.equal(row.publishedToAuthor,false);
    // Real emulator sign-ins exercise the author API with a different UID from staff.
    async function provisionWriter(writerUid,authorId,authorizedProjectIds) {
      await deps.auth.createUser({uid:writerUid,email:writerUid+'@example.test',emailVerified:true,password});
      await deps.native.doc('author_identity_mappings/'+authorId).set({firebaseUidVerified:true,firebaseUid:writerUid});
      await deps.native.doc('author_uid_links/'+writerUid).set({authorId,status:'active'});
      await deps.native.doc('author_accounts/'+writerUid).set({authorId,firebaseUid:writerUid,status:'active',
        roles:['author'],authorizedProjectIds,authorWorkspaceEligible:true});
    }
    const owner='test-owner-persistence', other='test-other-persistence';
    await provisionWriter(owner,author.id,[project.id]);
    await provisionWriter(other,crm.authors[0].id,[]);
    async function readWorkspace(writerUid) {
      await signOut(client.auth);
      const {user}=await signInWithEmailAndPassword(client.auth,writerUid+'@example.test',password);
      const response=await handler({method:'GET',url:'/api/v1/author-portal/workspace',
        headers:{authorization:'Bearer '+await user.getIdToken()}});
      assert.equal(response.status,200);
      assert.equal(response.body.firebaseUid,writerUid);
      return response.body;
    }
    const before=await readWorkspace(owner);
    assert.equal(before.projects.find(item=>item.id===project.id)?.target,changedProject.target);
    assert.deepEqual(before.royalties,[]);
    assert.equal((await call('royalties',request)).status,403);
    await signOut(client.auth);
    await login();
    const publish=client.royaltyWrite(ledger,client.publishStatementToAuthor(ledger,row.id,'Staff',at)).body;
    assert.equal((await call('royalties',publish)).status,200);
    assert.equal((await call('royalties',publish)).status,409);
    const after=await readWorkspace(owner);
    assert.deepEqual(after.royalties.map(item=>[item.id,item.amount]),[[row.id,row.amount]]);
    assert.ok(!('reportRef' in after.royalties[0]));
    const isolated=await readWorkspace(other);
    assert.deepEqual(isolated.royalties,[]);
    assert.deepEqual(isolated.projects,[]);
    await signOut(client.auth);
    await login();
    const loaded = await load();
    assert.equal(loaded.projects.find(p=>p.id===project.id).target,changedProject.target);
    assert.equal(loaded.ops.runs[0].state,'in_production');
    assert.equal(loaded.ops.catalogue[0].editionId,edition);
    assert.equal(loaded.knownIds.catalogue_entries.has(edition),true);
    assert.equal(loaded.royalties.statements[0].publishedToAuthor,true);
    assert.equal((await call(route)).body.draft.editions[edition].sellingPricePaise,30000);
    assert.equal(loaded.crm.authors.find(a=>a.id===crm.authors[0].id)?.name,'Edited test author');
    assert.equal(loaded.agreementSettings.signatoryName,'Revised desk');
    assert.equal(loaded.agreementSettings.defaultTermsVersion,2);
    assert.deepEqual(loaded.agreementSettings.defaultTermsSections,revised.defaultTermsSections);
    const saved = loaded.support.find(t=>t.id===opened[0].id);
    assert.equal(saved.state,'resolved');
    assert.equal(saved.messages.at(-1).text,'Test reply');
    await deps.native.doc('admins/'+uid).update({active:false});
    assert.equal((await call('royalties',request)).status,403);
    assert.equal((await call(route)).status,403);
    await assert.rejects(client.syncAgreementSettings(initial.agreementSettings,known,uid),/permission-denied/);
  } finally {
    if(client){await terminate(client.db);await deleteApp(client.auth.app);}
    await unlink(bundle).catch(()=>{});
    await deps.close();
  }
});
