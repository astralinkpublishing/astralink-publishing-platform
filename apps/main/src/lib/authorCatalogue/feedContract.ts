import {parsePublicCatalogue} from './publicCatalogueProjection';
import {safeRecordId} from './productMetadata';
// Versioned central feed follows the existing Bookstore v1 publication envelope.
export function parseAuthorFeed(raw:unknown,versioned:boolean){
 if(!versioned)return parsePublicCatalogue(raw);
 const object=(v:unknown):Record<string,unknown>=>{
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid published catalogue record');
  return v as Record<string,unknown>;
 };
 const e=object(raw);
 if(e.version!==1||e.channel!=='bookstore')throw Error('Invalid published catalogue');
 const d=object(e.data);
 if(d.published!==true||!safeRecordId(d.revision)||!Array.isArray(d.books)||!Array.isArray(d.authors)||d.books.length>10000||d.authors.length>10000)throw Error('Invalid published catalogue revision');
 const books=d.books.filter(v=>{const b=object(v);return b.published===true&&!b.archivedAt;});
 const authors=d.authors.filter(v=>{const a=object(v);return a.published===true&&a.showOnOurAuthors!==false&&!a.archivedAt;});
 return parsePublicCatalogue({books,authors,homepage:d.homepage});
}
