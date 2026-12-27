import assert from 'node:assert/strict';
import {parseAuthorFeed} from '../src/lib/authorCatalogue/feedContract.ts';
import {createCatalogueAdapter} from '../review/m03/bookstore/src/lib/integration/adapters.ts';
const actualBookstore=createCatalogueAdapter('http://127.0.0.1:3001',fetch,true);
async function assertConsumerParity(raw){
 const main=parseAuthorFeed(raw,true),store=await actualBookstore.load();
 assert.deepEqual(store,main);
 return main;
}
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createReviewCatalogueFeed} from '../server/catalogue/reviewFeed.mjs';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {createCatalogueRepository,CATALOGUE_COLLECTIONS} from '../server/catalogue/repository.mjs';
const projectId='demo-astralink-m02';
assert.equal(process.env.GCLOUD_PROJECT,projectId);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
const app=initializeApp({projectId},'m03-real-catalogue');
const db=getFirestore(app),auth=getAuth(app);
async function actor(name,claims){
 const email=name+'@example.test',password='fixture-only-password123';
 const user=await auth.createUser({email,password,emailVerified:true});
 await auth.setCustomUserClaims(user.uid,claims);
 await db.doc('admins/'+user.uid).set({role:'admin',active:true});
 const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-only',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
 assert.equal(response.status,200);
 return {uid:user.uid,token:(await response.json()).idToken};
}
let child;
const feed=createReviewCatalogueFeed({db,auth});
async function admin(path,token,body){
 const res=await fetch('http://127.0.0.1:3001/api/admin/v1/catalogue'+path,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error'});
 assert.equal(res.headers.get('cache-control'),'no-store');
 return {status:res.status,data:await res.json()};
}
async function getFeed(options={}){
 const response=await fetch('http://127.0.0.1:3001/api/bookstore/v1/catalogue',{redirect:'error',...options});
 assert.equal(response.headers.get('cache-control'),'no-store');
 return {status:response.status,data:await response.json()};
}
try{
 child=spawn(process.execPath,['scripts/isolated-run.mjs','main','start'],{stdio:'inherit'});
 let ready=false;
 for(let i=0;i<60;i++){
  try{const first=await getFeed();assert.equal(first.status,503);ready=true;break;}catch{await new Promise(r=>setTimeout(r,500));}
 }
 assert.ok(ready,'Isolated Main catalogue endpoint not ready');
 assert.equal((await getFeed({method:'POST'})).status,405);
 const manager=await actor('cat-manager',{catalogueManager:true}),publisher=await actor('cat-publisher',{cataloguePublisher:true});
 assert.equal((await admin('/feed/preview')).status,401);
 assert.equal((await admin('/feed/preview','invalid')).status,401);
 assert.equal((await admin('/capabilities',manager.token)).data.data.capabilities.publicationApprover,false);
 assert.equal((await admin('/capabilities',publisher.token)).data.data.capabilities.publicationApprover,true);
 assert.equal((await admin('/books',publisher.token,{book:{}})).status,404);
 const repo=()=>createCatalogueRepository({auth,db});
 const a={authorId:'AST-A201',slug:'catalogue-author',displayName:'Catalogue Author',showOnOurAuthors:true};
 await db.doc('authors/'+a.authorId).set({id:a.authorId,name:a.displayName,portalEmail:'private@example.test'});
 await db.doc('authors/AST-A202').set({id:'AST-A202',name:'Other Author'});
 const attempts=await Promise.allSettled([repo().upsertAuthorDraft({idToken:manager.token,requestId:'req-a1',input:a}),repo().upsertAuthorDraft({idToken:manager.token,requestId:'req-a2',input:{...a,authorId:'AST-A202'}})]);
 assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(attempts.filter(r=>r.status==='rejected').length,1);
 assert.equal(attempts.find(r=>r.status==='rejected').reason.code,'duplicate_author_slug');
 const winner=attempts.find(r=>r.status==='fulfilled').value;
 const authorId=winner.authorId;
 const changeAuthor=(targetStatus,requestId,token=publisher.token)=>repo().transitionAuthorStatus({idToken:token,requestId,authorId,targetStatus,expectedDigest:winner.revisionDigest});
 await changeAuthor('review','req-ar',manager.token);
 await assert.rejects(()=>changeAuthor('approved','req-deny',manager.token),{code:'forbidden'});
 await changeAuthor('approved','req-aa');await changeAuthor('published','req-ap');
 const bookId='AST-B201',project='AST-P201',editionId='AST-B201-PB';
 await db.doc('projects/'+project).set({id:project,authorId,bookId});
 const input={bookId,projectId:project,slug:'catalogue-book',title:'Catalogue Test Book',synopsis:'A synthetic book used solely for integration tests.',authorIds:[authorId],editions:[{editionId,format:'paperback',isbn13:'9780306406157'}]};
 const book=await repo().upsertBookDraft({idToken:manager.token,requestId:'req-bd',input});
 const changeBook=(targetStatus,requestId,token=publisher.token)=>repo().transitionBookStatus({idToken:token,requestId,bookId,targetStatus,expectedDigest:book.revisionDigest});
 await changeBook('review','req-br',manager.token);await changeBook('approved','req-ba');
 await assert.rejects(()=>changeBook('published','req-no-link'),{code:'missing_medusa_binding'});
 const link={bookId,editionId,projectId:project,format:'paperback',isbn13:'9780306406157',sku:'AST-B201-PB',medusaProductId:'prod_fixture',medusaVariantId:'variant_fixture',productClass:'bookstore_edition',currency:'INR',priceMinor:39900,mrpMinor:49900,manageInventory:true,inventoryQuantity:10,active:true};
 await assert.rejects(()=>repo().saveMedusaEditionLink({idToken:manager.token,requestId:'req-wrong-project',link:{...link,projectId:'wrong-project'}}),{code:'project_book_mismatch'});
 await repo().saveMedusaEditionLink({idToken:manager.token,requestId:'req-link',link});
 await changeBook('published','req-bp');
 assert.equal((await repo().readPublishedBooks()).length,1);
 assert.equal((await getFeed()).status,503);
 const preview=await feed.preview();
 await assert.rejects(()=>feed.approve(manager.token,preview.digest),{statusCode:403});
 await assert.rejects(()=>feed.approve(publisher.token,'a'.repeat(64)),{statusCode:409});
 const adminPreview=await admin('/feed/preview',manager.token);
 assert.equal(adminPreview.status,200);assert.equal(adminPreview.data.data.digest,preview.digest);
 const approval={digest:preview.digest,guardRevision:adminPreview.data.data.guardRevision};
 assert.equal((await admin('/feed/approve',manager.token,approval)).status,403);
 assert.equal((await admin('/feed/approve',publisher.token,{...approval,guardRevision:approval.guardRevision+1})).status,409);
 assert.equal((await admin('/feed/approve',publisher.token,{...approval,extra:true})).status,400);
 assert.equal((await admin('/feed/approve',publisher.token,approval)).data.data.revision,preview.digest);
 const published=await getFeed();
 assert.equal(published.status,200);assert.equal(published.data.version,1);assert.equal(published.data.channel,'bookstore');
 assert.equal(published.data.data.revision,preview.digest);
 assert.equal(published.data.data.books[0].id,bookId);
 assert.equal(published.data.data.books[0].price,399);
 assert.equal(published.data.data.books[0].editions[0].priceMinor,39900);
 assert.equal(published.data.data.books[0].astralinkStoreEnabled,false);
 assert.equal(published.data.data.authors[0].id,authorId);
 assert.ok(!JSON.stringify(published.data).includes('private@example.test'));
 const parity=await assertConsumerParity(published.data);
 assert.equal(parity.books[0].editions[0].priceMinor,39900);
 assert.equal(parity.books[0].authorId,parity.authors[0].id);
 assert.equal(parity.books[0].astralinkStoreEnabled,false);
 await repo().saveMedusaEditionLink({idToken:manager.token,requestId:'req-price',link:{...link,priceMinor:44900}});
 assert.equal((await repo().readPublishedBooks())[0].editions[0].priceMinor,44900);
 assert.equal((await getFeed()).status,503);
 assert.equal((await admin('/feed/approve',publisher.token,approval)).status,409);
 const repriced=(await admin('/feed/preview',publisher.token)).data.data;
 assert.equal((await admin('/feed/approve',publisher.token,{digest:repriced.digest,guardRevision:repriced.guardRevision})).status,200);
 const updated=await getFeed();assert.equal(updated.data.data.books[0].price,449);await assertConsumerParity(updated.data);
 await assert.rejects(()=>repo().upsertBookDraft({idToken:manager.token,requestId:'req-edit',input}),{code:'withdraw_first'});
 await assert.rejects(()=>changeBook('draft','req-withdraw-deny',manager.token),{code:'forbidden'});
 await assert.rejects(()=>changeAuthor('archived','req-linked'),{code:'linked_publication'});
 await changeBook('archived','req-withdraw');
 assert.equal((await repo().readPublishedBooks()).length,0);
 await changeAuthor('archived','req-author-withdraw');
 assert.equal((await repo().readPublishedAuthors()).length,0);
 assert.equal((await getFeed()).status,503);
 await assert.rejects(()=>actualBookstore.load(),{code:'unavailable'});
 const empty=await feed.preview();await feed.approve(publisher.token,empty.digest);
 const approvedEmpty=await getFeed();assert.equal(approvedEmpty.status,200);
 assert.deepEqual(approvedEmpty.data.data.books,[]);assert.deepEqual(approvedEmpty.data.data.authors,[]);await assertConsumerParity(approvedEmpty.data);
 console.log('M03 real HTTP consumer parity: pinned Bookstore adapter and Main author parser agree on approval, repricing, withdrawal and empty revision');
 console.log('M03 actual Main HTTP catalogue: unapproved, approved, price invalidation, withdrawal and approved-empty revisions passed');
 assert.equal((await db.doc('projects/'+project).get()).data().bookId,bookId);
 await db.doc('admins/'+manager.uid).update({active:false});
 await assert.rejects(()=>repo().adminListBooks(manager.token),{code:'forbidden'});
 assert.equal((await admin('/feed/preview',manager.token)).status,403);
 console.log('M03 isolated Admin HTTP permissions, exact preview approval and stale revision conflict passed');
 console.log('M03 actual catalogue Auth/Firestore transaction lifecycle, concurrent uniqueness, permissions, commerce-link refresh and withdrawal passed');
}finally{if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([once(child,'exit'),new Promise(r=>setTimeout(r,2000))]);}await db.terminate();await deleteApp(app);}
