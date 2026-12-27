// Read-only recovery manifest. Never writes to Firestore or external providers.
import { readFile, writeFile, realpath } from 'node:fs/promises';
import { basename, dirname, resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { applicationDefault, initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { isValidIsbn13, normalizeIsbn13, isValidId } from '../catalogue/contract.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const expected=JSON.parse(await readFile(new URL('../../firebase-applet-config.json',import.meta.url),'utf8'));
const [projectId,databaseId,output,...extra]=process.argv.slice(2);
if(extra.length||!output||!isAbsolute(output)||projectId!==expected.projectId||databaseId!==expected.firestoreDatabaseId||databaseId==='(default)'||
  process.env.FIRESTORE_EMULATOR_HOST||process.env.FIREBASE_AUTH_EMULATOR_HOST)
  throw Error('Usage: node server/maintenance/legacyBookReview.mjs <configured-project> <configured-named-db> <absolute-new-private-report.json>. Emulator and default DB targets are refused.');
const realParent=await realpath(dirname(output));
const out=resolve(realParent,basename(output));
const rel=relative(await realpath(root),out);
if(rel===''||(!rel.startsWith('..'+sep)&&rel!=='..'&&!isAbsolute(rel)))
  throw Error('Report must be outside the repository.');
const fields={
  books:['id','title','authorId','authorName','genre','description','price','mrp','sellingPrice','isbn','cover','amazon','flipkart','kindle','playbooks','astralinkStore','astralinkStoreEnabled','displayOrder'],
  approved_authors:['id','name','penName','authUid','archivedAt'],
  authors:['id','name','penName','authUid'],
  ppms_projects:['id','bookId','authorId','bookSource'],
  ppms_isbns:['isbn','projectId','authorId','editionId','format'],
  projects:['id','bookId','authorId','title','editions','publishedDemo'],
  catalogue_books:['bookId','projectId','title','authorIds','editions','status'],
  catalogue_authors:['authorId'],
  author_royalties:['id','authorId','bookTitle'],
};
const max=1000;
const str=v=>typeof v==='string'?v.trim():'';
const paise=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&Number.isSafeInteger(Math.round(v*100))?Math.round(v*100):null;
const sampleId=v=>/^(demo|sample|static-demo)[-_]/i.test(str(v));
const byId=docs=>new Map(docs.map(d=>[d.id,d]));
const addIndex=(map,key,value)=>{if(key)map.set(key,[...(map.get(key)??[]),value]);};
const app=initializeApp({projectId,credential:applicationDefault()},'legacy-book-read-only');
const db=getFirestore(app,databaseId);
try {
  const keys=Object.keys(fields);
  const snapshots=await db.runTransaction(tx=>Promise.all(keys.map(k=>tx.get(db.collection(k).select(...fields[k]).limit(max+1)))),{readOnly:true});
  if(snapshots.some(s=>s.size>max))throw Error('More than 1000 documents in one collection; use a paginated reviewed export, no partial report written.');
  const data=Object.fromEntries(keys.map((key,i)=>[key,snapshots[i].docs.map(d=>({...d.data(),sourceId:d.data().id??null,id:d.id}))]));
  const legacyAuthors=byId(data.approved_authors), canonicalAuthors=byId(data.authors);
  const legacyProjects=new Map(), projects=new Map(), isbnOwners=new Map(), catalogueByBook=new Map();
  for(const p of data.ppms_projects)addIndex(legacyProjects,p.bookId,p);
  for(const p of data.projects)addIndex(projects,p.bookId,p);
  for(const b of data.catalogue_books)addIndex(catalogueByBook,b.bookId??b.id,b);
  for(const b of data.books){const isbn=normalizeIsbn13(b.isbn);if(isValidIsbn13(isbn))addIndex(isbnOwners,isbn,b.id);}
  for(const b of data.catalogue_books)for(const e of Array.isArray(b.editions)?b.editions:[]){
    const isbn=normalizeIsbn13(e.isbn13);if(isValidIsbn13(isbn))addIndex(isbnOwners,isbn,b.bookId??b.id);
  }
  const rows=data.books.map(book=>{
    const issues=[];
    const hold=reason=>issues.push(reason);
    const isbn=normalizeIsbn13(book.isbn);
    const author=legacyAuthors.get(book.authorId);
    const existingAuthor=canonicalAuthors.get(book.authorId);
    const history=legacyProjects.get(book.id)??[];
    const matches=projects.get(book.id)??[];
    const project=matches.length===1?matches[0]:null;
    const existing=catalogueByBook.get(book.id)??[];
    if(sampleId(book.id)||sampleId(book.authorId))hold('synthetic-identifier-excluded');
    if(!isValidId(book.id)||!str(book.title)||book.sourceId&&book.sourceId!==book.id)hold('invalid-book-identity');
    if(!author||author.archivedAt||author.sourceId&&author.sourceId!==author.id)hold('legacy-author-unconfirmed');
    if(!existingAuthor)hold('canonical-author-missing');
    if(author&&existingAuthor&&str(author.authUid)&&str(existingAuthor.authUid)&&author.authUid!==existingAuthor.authUid)hold('author-uid-conflict');
    if(matches.length!==1)hold(matches.length?'multiple-canonical-projects':'canonical-project-missing');
    if(project&&(project.authorId!==book.authorId||project.publishedDemo))hold('canonical-project-owner-or-demo-conflict');
    if(history.length>1||history.some(p=>p.authorId!==book.authorId))hold('legacy-project-history-review');
    if(!isbn||!isValidIsbn13(isbn))hold('isbn-missing-or-invalid');
    if(isbn&&new Set(isbnOwners.get(isbn)??[]).size>1)hold('duplicate-isbn-across-books');
    if(existing.length)hold('existing-catalogue-record-no-overwrite');
    if(!data.catalogue_authors.some(a=>a.id===book.authorId||a.authorId===book.authorId))hold('catalogue-author-missing');
    const evidence=data.ppms_isbns.filter(e=>normalizeIsbn13(e.isbn??e.id)===isbn&&e.authorId===book.authorId&&history.some(p=>p.id===e.projectId));
    // The old books schema has one ISBN, no edition format or language. Never guess.
    const compatible=project&&Array.isArray(project.editions)?project.editions.filter(e=>evidence.some(x=>x.editionId===e.id&&x.format===e.format)): [];
    const edition=compatible.length===1?compatible[0]:null;
    if(!edition||!str(edition.language))hold('edition-format-and-language-review-required');
    if(!str(book.description)||str(book.description).length<10)hold('synopsis-review-required');
    return {
      legacyBookId:book.id, originalRecordId:book.sourceId, legacyAuthorId:book.authorId??null,
      status:issues.includes('synthetic-identifier-excluded')?'excluded':issues.length?'review-required':'mapping-candidate-not-approved',
      issues, canonicalProjectId:project?.id??null, legacyProjectIds:history.map(p=>p.id),
      // Private local recovery copy of the selected source catalogue fields, including original cover representation.
      source:Object.fromEntries(fields.books.filter(k=>Object.hasOwn(book,k)).map(k=>[k,book[k]])),
      draftMapping:{
        bookId:book.id,projectId:project?.id??null,authorIds:book.authorId?[book.authorId]:[],
        title:str(book.title),synopsis:str(book.description),genre:str(book.genre),
        coverReference:book.cover??null,language:edition?.language??null,pageCount:null,publicationDate:null,
        editions:edition?[{editionId:edition.id,format:edition.format,language:edition.language??null,isbn13:isbn}]:[],
        unallocatedLegacyIsbn:isbn||null,
        legacyPricePaise:paise(book.price),legacyMrpPaise:paise(book.mrp),legacySellingPricePaise:paise(book.sellingPrice),
        storefrontVisible:false,requiresOwnerReview:true,
      },
    };
  });
  const counts=Object.fromEntries(keys.map(k=>[k,data[k].length]));
  const summary={counts,excluded:rows.filter(r=>r.status==='excluded').length,reviewRequired:rows.filter(r=>r.status==='review-required').length,mappingCandidates:rows.filter(r=>r.status==='mapping-candidate-not-approved').length,written:0};
  const report={version:1,generatedAt:new Date().toISOString(),target:{projectId,databaseId},summary,rows};
  const serialized=JSON.stringify(report,null,2);
  // New file only, private local permissions; never print individual records.
  await writeFile(out,serialized,{encoding:'utf8',mode:0o600,flag:'wx'});
  console.log(JSON.stringify({...summary,reportSha256:createHash('sha256').update(serialized).digest('hex')},null,2));
} finally {
  await db.terminate().catch(()=>{});
  await deleteApp(app);
}
