import assert from 'node:assert/strict'
import {initializeApp,deleteApp} from 'firebase-admin/app'
import {getFirestore} from 'firebase-admin/firestore'
import {CustomerIdentityRegistry} from '../Astralink-Commerce/src/lib/customer-identity-registry'
async function main(){
 const projectId='demo-astralink-m02'
 if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.GCLOUD_PROJECT!==projectId)throw Error('Refusing non-emulator target')
 const app=initializeApp({projectId},'registry-test')
 const db=getFirestore(app)
 try{
  const registry=new CustomerIdentityRegistry(db)
  const same=await Promise.all([registry.claim('uid-alpha','alpha@example.test'),registry.claim('uid-alpha','alpha@example.test')])
  const created=same.find(x=>x.kind==='new')
  assert.ok(created&&created.kind==='new')
  assert.equal(same.filter(x=>x.kind==='new').length,1)
  assert.equal(same.filter(x=>x.kind==='conflict').length,1)
  assert.equal((await registry.claim('uid-beta','alpha@example.test')).kind,'conflict')
  await assert.rejects(()=>registry.bind('uid-alpha','wrong','customer-alpha'))
  await registry.bind('uid-alpha',created.nonce,'customer-alpha')
  const restarted=new CustomerIdentityRegistry(db)
  assert.deepEqual(await restarted.claim('uid-alpha','changed@example.test'),{kind:'bound',customerId:'customer-alpha'})
  const second=await restarted.claim('uid-beta','beta@example.test')
  assert.ok(second.kind==='new')
  await assert.rejects(()=>restarted.bind('uid-beta',second.nonce,'customer-alpha'))
  assert.equal((await restarted.claim('uid-beta','beta@example.test')).kind,'conflict')
  console.log('M02 durable identity registry concurrency, restart and reverse-binding checks passed')
 }finally{await db.terminate();await deleteApp(app)}
}
main().catch(e=>{console.error(e);process.exitCode=1})
