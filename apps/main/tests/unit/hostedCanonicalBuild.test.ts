import {describe,it,expect} from 'vitest';
import {validateHostedCanonicalBuild} from '../../src/features/agreements/hostedCanonicalBuild';
const project='astralink-staging-fixture',live='astralink-live-fixture';
const firebase={projectId:project,apiKey:'public-fixture-key',appId:'1:123456789012:web:abc123',authDomain:project+'.firebaseapp.com',firestoreDatabaseId:'(default)',storageBucket:project+'.firebasestorage.app',messagingSenderId:'123456789012'};
const env={VITE_STAGED_AGREEMENTS:'true',VITE_CANONICAL_PUBLISHING_REQUESTS:'true',VITE_STAGING_FIREBASE_CONFIG:JSON.stringify(firebase),ASTRALINK_STAGING_PRODUCTION_PROJECT_ID:live,VITE_CANONICAL_STAGING_WEBSITE_URL:'https://web.staging-fixture.org',VITE_CANONICAL_PUBLISHING_API_URL:'https://api.staging-fixture.org',VITE_CANONICAL_AUTHOR_PORTAL_URL:'https://author.staging-fixture.org'};
describe('hosted canonical staging build',()=>{
 it('accepts only explicit isolated build configuration',()=>expect(validateHostedCanonicalBuild(env,live,'build','canonical-staging').projectId).toBe(project));
 it('rejects deployment context, production flags, wrong projects and unsafe origins',()=>{
  for(const change of [{NETLIFY:'true'},{CONTEXT:'production'},{VITE_PRODUCTION_PPMS:'true'},{VITE_STAGED_AGREEMENTS:'false'},{VITE_CANONICAL_STAGING_WEBSITE_URL:'https://astralink.in'},{VITE_CANONICAL_STAGING_WEBSITE_URL:env.VITE_CANONICAL_AUTHOR_PORTAL_URL},{VITE_STAGING_FIREBASE_CONFIG:JSON.stringify({...firebase,projectId:live})},{VITE_STAGING_FIREBASE_CONFIG:JSON.stringify({...firebase,privateKey:'not allowed'})},{ASTRALINK_STAGING_PRODUCTION_PROJECT_ID:project}])expect(()=>validateHostedCanonicalBuild({...env,...change},live,'build','canonical-staging')).toThrow();
  expect(()=>validateHostedCanonicalBuild(env,live,'serve','canonical-staging')).toThrow();
  expect(()=>validateHostedCanonicalBuild(env,live,'build','production')).toThrow();
 });
});

it('shared project accepts only the dedicated sandbox database and bucket',()=>{
 const id='spartan-monument-v7cdj';
 const f={...firebase,projectId:id,appId:'1:709922153883:web:abcd',messagingSenderId:'709922153883',
   authDomain:id+'.firebaseapp.com',firestoreDatabaseId:'astralink-sandbox',storageBucket:id+'-sandbox'};
 const build=(values:object)=>validateHostedCanonicalBuild({...env,ASTRALINK_STAGING_PRODUCTION_PROJECT_ID:id,VITE_STAGING_FIREBASE_CONFIG:JSON.stringify({...f,...values})},id,'build','canonical-staging');
 expect(build({}).projectId).toBe(id);
 for(const values of [{firestoreDatabaseId:'(default)'},{firestoreDatabaseId:'other'},{storageBucket:id+'.firebasestorage.app'}])expect(()=>build(values)).toThrow();
});
