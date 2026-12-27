import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import {beforeEach,test} from 'node:test';
import {db,DEFAULT_AGREEMENT_SETTINGS} from './helpers/workspaceFirestoreFake.ts';

const store = new URL('../src/firebase/workspaceStore.ts',import.meta.url).href;
const fake = new URL('./helpers/workspaceFirestoreFake.ts',import.meta.url).href;
const hooks = registerHooks({resolve(specifier,context,next){
  if(context.parentURL===store) return {url:fake,shortCircuit:true};
  return next(specifier,context);
}});
const {loadPpmsWorkspaceFromFirestore:reload,syncCrm,syncProjects,syncAgreementSettings} = await import(store);
hooks.deregister();
beforeEach(()=>db.clear());

test('saving an author bio preserves a newer phone number and bank details',async()=>{
  const author = {id:'a1',name:'Writer',title:'Book',status:'Demo author',bio:'Old',mobileNumber:'111'};
  const before = await reload();
  await syncCrm(before.crm,{authors:[author],leads:[]},before.knownIds,'admin1');
  const snapshot = await reload();
  const bankDetails = {bankName:'Fixture'};
  db.set('authors/a1',{...db.get('authors/a1'),mobileNumber:'222',bankDetails});
  await syncCrm(snapshot.crm,{authors:[{...author,bio:'Edited'}],leads:[]},snapshot.knownIds,'admin2');
  const saved = (await reload()).crm.authors[0];
  assert.equal(saved.bio,'Edited');
  assert.equal(saved.mobileNumber,'222');
  assert.deepEqual(saved.bankDetails,bankDetails);
});

test('changing a project date keeps tasks added by a second editor',async()=>{
  const project = {id:'p1',authorId:'a1',bookId:'b1',title:'Book',state:'active',stage:'Editing',
    plan:{name:'Infinity',source:'demo_reference',capturedAt:'2026-12-23'},target:'',tasks:[]};
  const first = await reload();
  await syncProjects([], [project],first.knownIds,'admin1');
  const before = await reload();
  const tasks = [{id:'task1',title:'Review'}];
  db.set('projects/p1',{...db.get('projects/p1'),tasks});
  await syncProjects(before.projects,[{...project,target:'2027-01-02'}],before.knownIds,'admin2');
  const saved = (await reload()).projects[0];
  assert.equal(saved.target,'2027-01-02');
  assert.deepEqual(saved.tasks,tasks);
});

test('publisher settings preserve explicitly blank optional fields across reloads',async()=>{
  const before = await reload();
  const settings = {...DEFAULT_AGREEMENT_SETTINGS,publisherTagline:'',signatoryDesignation:'',adminSignatureDataUrl:''};
  await syncAgreementSettings(settings,before.knownIds,'admin1');
  const loaded = (await reload()).agreementSettings;
  assert.equal(loaded.publisherTagline,'');
  assert.equal(loaded.signatoryDesignation,'');
  assert.equal(loaded.adminSignatureDataUrl,'');
});

test('legacy settings start at v1 and a saved master revision survives reload',async()=>{
  const {defaultTermsVersion,...legacy} = DEFAULT_AGREEMENT_SETTINGS;
  db.set('agreement_settings/default',legacy);
  const before = await reload();
  assert.equal(before.agreementSettings.defaultTermsVersion,defaultTermsVersion);
  const next = {...before.agreementSettings,defaultTermsVersion:2,defaultTermsSections:[{id:'one',heading:'Test',body:'Revised'}]};
  await syncAgreementSettings(next,before.knownIds,'admin1');
  const saved = (await reload()).agreementSettings;
  assert.equal(saved.defaultTermsVersion,2);
  assert.deepEqual(saved.defaultTermsSections,next.defaultTermsSections);
});

test('a signature edit leaves a concurrently revised template in place',async()=>{
  db.set('agreement_settings/default',DEFAULT_AGREEMENT_SETTINGS);
  const before = await reload();
  const clauses = [{id:'new',heading:'Terms',body:'Second'}];
  db.set('agreement_settings/default',{...DEFAULT_AGREEMENT_SETTINGS,defaultTermsVersion:2,defaultTermsSections:clauses});
  await syncAgreementSettings({...before.agreementSettings,adminSignatureDataUrl:'edited'},
    before.knownIds,'admin1',before.agreementSettings);
  const saved = (await reload()).agreementSettings;
  assert.equal(saved.adminSignatureDataUrl,'edited');
  assert.equal(saved.defaultTermsVersion,2);
  assert.deepEqual(saved.defaultTermsSections,clauses);
});
