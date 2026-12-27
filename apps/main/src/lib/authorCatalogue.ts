import {parsePublicCatalogue,type PublicCatalogue,type PublicBookRecord} from './authorCatalogue/publicCatalogueProjection';
import {buildAuthorSlugIndex} from './authorCatalogue/authorSlug';
import {parseAuthorFeed} from './authorCatalogue/feedContract';
export {parseAuthorFeed} from './authorCatalogue/feedContract';
import {appOrigin} from './splitNavigation';
export type PublicProfile={id:string;name:string;role:string;category:string;photo:string;bio:string;books:PublicBookRecord[];slug:string};
const empty:PublicCatalogue={books:[],authors:[]};
const configuredOrigin=appOrigin(import.meta.env.VITE_ASTRALINK_BOOKSTORE_ORIGIN);
export const authorReview=typeof window!=='undefined'&&import.meta.env.DEV&&import.meta.env.MODE!=='test'&&!['astralink.in','www.astralink.in'].includes(window.location.hostname)&&!window.location.hostname.endsWith('.astralink.in')&&!import.meta.env.VITE_ASTRALINK_PUBLIC_CATALOGUE_URL?.trim()&&import.meta.env.VITE_ASTRALINK_AUTHOR_REVIEW!=='false';
export function profilePath(slug?:string){return '/authors'+(slug?'/'+encodeURIComponent(slug):'');}
export function currentAuthorSlug(url:URL){const path=url.pathname.match(/^\/(?:authors|our-authors|published-authors)\/([^/]+)\/?$/i);const hash=url.hash.match(/^#\/?(?:authors|our-authors|published-authors)\/([^/?#]+)(?:[?#]|$)/i);try{const slug=decodeURIComponent(path?.[1]||hash?.[1]||'');return slug&&slug!=='.'&&slug!=='..'&&!/[\\/%\u0000-\u001f]/.test(slug)?slug:undefined;}catch{return undefined;}}
export function profilesFromCatalogue(c:PublicCatalogue):PublicProfile[]{
 const roster=c.authors.map(a=>{const books=c.books.filter(b=>b.authorId===a.id);const lead=books.find(b=>b.title===a.featuredBookTitle)||books[0];return {id:a.id,name:a.name,role:a.role||lead?.authorRole||'',category:a.category||lead?.genre||'',photo:a.photo||lead?.authorPhoto||'',bio:a.bio||lead?.authorBio||'',books,slug:''};});
 for(const b of c.books){if(b.authorId&&b.authorId!=='MANUAL'||!b.authorBio&&!b.authorPhoto&&!b.authorRole)continue;const id='BOOK-AUTH-'+b.id;if(!roster.some(a=>a.id===id))roster.push({id,name:b.authorName,role:b.authorRole||'',category:b.genre,photo:b.authorPhoto||'',bio:b.authorBio||'',books:[b],slug:''});}
 const index=buildAuthorSlugIndex(roster);return roster.map(a=>({...a,slug:index.slugById.get(a.id)||a.id}));
}
export function bookLink(id:string){return configuredOrigin ? configuredOrigin+'/books/'+encodeURIComponent(id) : undefined;}
const RASTER_DATA_IMAGE_RE=/^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
export function authorImage(src:string){if(!src)return '';if(src.length<=600_000&&RASTER_DATA_IMAGE_RE.test(src))return src;if(src.startsWith('/assets/'))return authorReview?src:configuredOrigin?configuredOrigin+src:src;try{const u=new URL(src);return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch{return '';}}
export function authorFeedUrl(raw:string|undefined,origin:string,allowLoopback=false){try{const u=new URL(raw?.trim()||'/api/authors/catalogue',origin);return u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&!u.search&&(u.origin===origin||raw?.startsWith('https://'))?u.href:null;}catch{return null;}}
async function readBounded(response:Response){const reader=response.body?.getReader();if(!reader)throw Error('Missing response body');const chunks:Uint8Array[]=[];let total=0;try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>8*1024*1024){await reader.cancel();throw Error('Catalogue too large');}chunks.push(value);}}finally{reader.releaseLock();}const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
export async function loadAuthorCatalogue(signal?:AbortSignal, allowPreview=true):Promise<PublicCatalogue>{
 if(allowPreview&&import.meta.env.DEV&&authorReview){const {previewCatalogue}=await import('./authorCatalogue/sample');return parsePublicCatalogue(previewCatalogue);}
 const raw=import.meta.env.VITE_ASTRALINK_PUBLIC_CATALOGUE_URL,versioned=import.meta.env.VITE_ASTRALINK_CATALOGUE_MODE==='central-v1'||!raw?.trim();
 const url=authorFeedUrl(versioned?undefined:raw,window.location.origin,import.meta.env.VITE_COMBINED_STAGING==='true');if(!url)throw Error('Catalogue not configured');
 const response=await fetch(url,{credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',headers:{Accept:'application/json'},signal:signal?AbortSignal.any([signal,AbortSignal.timeout(12000)]):AbortSignal.timeout(12000)});
 if(!response.ok||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('Catalogue unavailable');
 return parseAuthorFeed(await readBounded(response),versioned);
}
export const emptyAuthorCatalogue=empty;
