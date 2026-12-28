// Approved public directory feed. Explicit approval binds the entire bounded projection.
import {computeDigest,assertNoPrivateFields,isValidId,validatePublicHttpsUrl} from './contract.mjs';
import {deriveAdminCapabilities} from './repository.mjs';
const CONTROL='catalogue_feed_control',REVISIONS='catalogue_feed_revisions';
const MAX=1000,MAX_BYTES=8*1024*1024;
const unavailable=()=>Object.assign(new Error('Catalogue unavailable or awaiting approval.'),{statusCode:503});
const id=v=>{if(!isValidId(v))throw unavailable();return v;};
const text=(v,max=3000)=>{if(v==null)return '';if(typeof v!=='string'||v.length>max)throw unavailable();return v;};
const RASTER_DATA_IMAGE_RE=/^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const image=v=>{if(!v)return '';if(typeof v==='string'&&v.length<=600_000&&RASTER_DATA_IMAGE_RE.test(v))return v;return validatePublicHttpsUrl(v);};
const price=v=>{if(!Number.isSafeInteger(v)||v<=0||v>9999999999)throw unavailable();return v;};
const unique=values=>{if(new Set(values).size!==values.length)throw unavailable();};
async function rows(db,tx,name){
 const result=await tx.get(db.collection(name).limit(MAX+1));
 if(result.docs.length>MAX)throw unavailable();
 return result.docs.map(d=>({key:d.id,value:d.data()}));
}
async function snapshot(db,tx){
 const [authorRows,bookRows,pubRows]=await Promise.all([
  rows(db,tx,'catalogue_authors'),rows(db,tx,'catalogue_books'),rows(db,tx,'catalogue_publications')
 ]);
 const authorById=new Map(authorRows.filter(x=>x.value.status==='published'&&x.value.showOnOurAuthors===true).map(x=>[x.key,x.value]));
 const bookById=new Map(bookRows.map(x=>[x.key,x.value]));
 const books=[],authors=[],variants=[],editionIds=[];
 for(const {key,value:p} of pubRows){
  if(p.active!==true)continue;
  const b=bookById.get(key);
  if(!b||b.status!=='published'||p.bookId!==key||p.book?.bookId!==key||b.publishedRevision!==p.publishedRevision||computeDigest(p.book)!==p.projectionDigest)throw unavailable();
  const v=p.book;
  // The existing v1 consumer has one authorId. Do not silently flatten co-author
  // or hidden-profile publication into a misleading public author relationship.
  if(!Array.isArray(v.authorIds)||v.authorIds.length!==1||!authorById.has(v.authorIds[0]))throw unavailable();
  const aid=id(v.authorIds[0]),a=authorById.get(aid);
  if(a.authorId!==aid||!Array.isArray(v.editions)||!v.editions.length||v.editions.length>20)throw unavailable();
  const editions=v.editions.map(e=>{
   const eid=id(e.editionId);
   if(!['paperback','hardcover','ebook'].includes(e.format))throw unavailable();
   editionIds.push(eid);
   // Preserve signed snapshots of legacy editions, but allow display-only records.
   const linked=e.medusaVariantId!=null||e.medusaProductId!=null;
   if(linked){
    if(!/^variant_[A-Za-z0-9_-]+$/.test(e.medusaVariantId)||!/^prod_[A-Za-z0-9_-]+$/.test(e.medusaProductId))throw unavailable();
    variants.push(e.medusaVariantId);
   }
   const priced=linked||e.priceMinor!=null;
   if(priced&&e.currency!=='INR')throw unavailable();
   return {id:eid,published:true,format:e.format,language:text(e.language,80),isbn:text(e.isbn13,40),sku:text(e.sku,80),
    ...(linked?{medusaVariantId:e.medusaVariantId}:{}),
    ...(priced?{priceMinor:price(e.priceMinor),currency:'INR'}:{}),
    availability:e.stockStatus==='out_of_stock'?'out_of_stock':'unknown',gallery:[]};
  });
  const first=v.editions[0],selected=editions[0];
  books.push({id:id(key),published:true,title:text(v.title,160),authorId:aid,authorName:text(a.displayName,100),genre:text(v.categories?.[0],120),language:text(v.language,80),format:selected.format,...(selected.priceMinor?{price:selected.priceMinor/100,mrp:Math.max(price(first.mrpMinor??selected.priceMinor),selected.priceMinor)/100,sellingPrice:selected.priceMinor/100}:{}),isbn:selected.isbn,cover:image(v.coverImageUrl),description:text(v.synopsis),displayOrder:Number.isSafeInteger(v.displayOrder)?v.displayOrder:9999,...(first.medusaProductId?{medusaProductId:first.medusaProductId}:{}),editions,astralinkStoreEnabled:false,amazon:'',flipkart:''});
 }
 unique(editionIds);unique(variants);unique(books.map(b=>b.id));
 for(const [key,a] of authorById){
  if(a.authorId!==key)throw unavailable();
  const linked=books.filter(b=>b.authorId===key);
  authors.push({id:id(key),published:true,showOnOurAuthors:true,name:text(a.displayName,100),photo:image(a.photoUrl),role:text(a.role,100),category:text(a.category,60),location:text(a.location,100),bio:text(a.bio,1500),testimonial:text(a.testimonial,1000),featuredBookTitle:linked.find(b=>b.id===a.featuredBookId)?.title??linked[0]?.title??'',displayOrder:Number.isSafeInteger(a.displayOrder)?a.displayOrder:9999});
 }
 books.sort((a,b)=>a.id.localeCompare(b.id));authors.sort((a,b)=>a.id.localeCompare(b.id));
 const data={books,authors};
 assertNoPrivateFields(data);
 if(Buffer.byteLength(JSON.stringify(data))>MAX_BYTES-1024)throw unavailable();
 return {data,digest:computeDigest(data)};
}
// Existing production profiles use an explicit public-directory switch. Never
// derive a profile from CRM, author accounts, private projects or royalty data.
async function publicProfiles(db,tx){
 const [guard,prior]=await Promise.all([
  tx.get(db.doc('catalogue_mutation_lock/global')),tx.get(db.collection(REVISIONS).limit(1))
 ]);
 // A missing or withdrawn approval on a migrated site is not a fallback trigger.
 if(guard.exists||prior.docs.length)throw unavailable();
 const visible=v=>!v.archivedAt&&!v.deletedAt&&v.published!==false&&v.active!==false&&
   (v.status==null||v.status==='published')&&(v.visibility==null||v.visibility==='public');
 const [profiles,titles]=await Promise.all([rows(db,tx,'authors_public'),rows(db,tx,'books')]);
 const authors=[],books=[],byId=new Map();
 const display=(value,limit)=>typeof value==='string'?value.trim().slice(0,limit):'';
 const photo=value=>{try{return image(value);}catch{return '';}};

 for(const {key,value:v} of profiles){
  if(v.showOnOurAuthors!==true||!visible(v)||!isValidId(key)||!display(v.name,160)||(v.id&&v.id!==key))continue;
  const author={id:key,name:display(v.name,160),published:true,showOnOurAuthors:true,
   role:display(v.role,100),category:display(v.category,100),bio:display(v.bio,3000),
   photo:photo(v.photo),featuredBookTitle:display(v.featuredBookTitle,200),
   displayOrder:Number.isSafeInteger(v.displayOrder)?v.displayOrder:9999};
  authors.push(author);
  byId.set(key,author);
 }
 for(const {key,value:v} of titles){
  const author=byId.get(v.authorId);
  if(!author||!isValidId(key)||!visible(v)||v.showOnOurAuthors===false||!display(v.title,200))continue;
  const published=v.published===true||v.status==='published';
  if(!published&&v.title!==author.featuredBookTitle)continue;
  // A featured title may be displayed without publishing any other book fields.
  books.push({id:key,authorId:author.id,authorName:author.name,title:display(v.title,200),
    published:true,astralinkStoreEnabled:false,...(published?{cover:photo(v.cover),genre:display(v.genre,120)}:{})});
 }
 const data={authors,books};
 assertNoPrivateFields(data);
 if(Buffer.byteLength(JSON.stringify(data))>MAX_BYTES-1024)throw unavailable();
 return {version:1,channel:'bookstore',data:{published:true,revision:computeDigest(data),...data}};
}

export function createReviewCatalogueFeed({db,auth,allowPublicProfiles=false}){
 // No caller-supplied data can become published; preview and approval are server-only.
 return {
  async preview(){return db.runTransaction(tx=>snapshot(db,tx));},
  async adminPreview(idToken){
   const actor=await auth.verifyIdToken(idToken,true);
   return db.runTransaction(async tx=>{
    const staff=await tx.get(db.doc('admins/'+actor.uid));
    const capabilities=deriveAdminCapabilities(actor,staff.data());
    if(!capabilities.storefrontPreview)throw Object.assign(new Error('Administrator permission required.'),{statusCode:403});
    const guard=await tx.get(db.doc('catalogue_mutation_lock/global'));
    const {data,digest}=await snapshot(db,tx);
    return {digest,guardRevision:guard.data()?.revision??0,capabilities,data};
   });
  },
  async approve(idToken,expectedDigest,expectedGuardRevision){
   const actor=await auth.verifyIdToken(idToken,true);
   return db.runTransaction(async tx=>{
    const staff=await tx.get(db.doc('admins/'+actor.uid));
    if(!deriveAdminCapabilities(actor,staff.data()).publicationApprover)throw Object.assign(new Error('Publisher approval required.'),{statusCode:403});
    const guard=await tx.get(db.doc('catalogue_mutation_lock/global'));
    if(expectedGuardRevision!==undefined&&expectedGuardRevision!==(guard.data()?.revision??0))throw Object.assign(new Error('Catalogue changed since preview.'),{statusCode:409});
    const {digest}=await snapshot(db,tx);
    if(digest!==expectedDigest)throw Object.assign(new Error('Catalogue changed since preview.'),{statusCode:409});
    const active=db.doc(CONTROL+'/active'),revision=db.doc(REVISIONS+'/'+digest);
    const saved=await tx.get(revision);
    if(!saved.exists)tx.create(revision,{digest,approvedBy:actor.uid,approvedAt:new Date().toISOString()});
    tx.set(active,{digest,guardRevision:guard.data()?.revision??0,approvedBy:actor.uid,approvedAt:new Date().toISOString()});
    return digest;
   });
  },
  async read(){
   return db.runTransaction(async tx=>{
    const active=await tx.get(db.doc(CONTROL+'/active'));
    if(!active.exists){
     if(!allowPublicProfiles)throw unavailable();
     return publicProfiles(db,tx);
    }
    const control=active.data();
    if(typeof control.digest!=='string'||!/^[a-f0-9]{64}$/.test(control.digest))throw unavailable();
    const revision=await tx.get(db.doc(REVISIONS+'/'+control.digest));
    const guard=await tx.get(db.doc('catalogue_mutation_lock/global'));
    if(!revision.exists||revision.data().digest!==control.digest||control.guardRevision!==(guard.data()?.revision??0))throw unavailable();
    const {data,digest}=await snapshot(db,tx);
    if(digest!==control.digest)throw unavailable();
    return {version:1,channel:'bookstore',data:{published:true,revision:digest,...data}};
   });
  }
 };
}
export function reviewCatalogueHttpHandler(feed){
 return async (req,res)=>{
  res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});
  if(req.method!=='GET'){res.set('Allow','GET');return res.status(405).json({error:'Method not allowed.'});}
  if(Object.keys(req.query??{}).length)return res.status(400).json({error:'Invalid catalogue query.'});
  try{return res.status(200).json(await feed.read());}
  catch(err){if(err?.statusCode!==503)console.error('[catalogue-feed]',err?.code??'unknown',err?.message??String(err));return res.status(503).json({error:'Catalogue unavailable or awaiting approval.'});}
 };
}
