import {describe,it,expect} from 'vitest';
import {parseAuthorFeed,profilesFromCatalogue,currentAuthorSlug,profilePath,authorFeedUrl} from '../../src/lib/authorCatalogue';
const input={books:[{id:'b',title:'Book',authorName:'Writer',authorId:'a',published:true},{id:'hidden-book',title:'Hidden',authorName:'Hidden',authorId:'hidden',published:true,authorBio:'Do not display'}],authors:[{id:'a',name:'Writer',published:true,email:'private'},{id:'hidden',name:'Hidden',showOnOurAuthors:false}]};
describe('native publishing author directory',()=>{it('uses approved catalogue and stable linked authors only',()=>{const p=profilesFromCatalogue(parseAuthorFeed(input,false));expect(p.map(a=>a.id)).toEqual(['a']);expect(p[0].books.map(b=>b.id)).toEqual(['b']);expect(JSON.stringify(p)).not.toContain('private');expect(profilePath(p[0].slug)).toBe('/authors/writer');});it('validates versioned publication and slug paths',()=>{expect(()=>parseAuthorFeed({version:1,channel:'bookstore',data:input},true)).toThrow();expect(parseAuthorFeed({version:1,channel:'bookstore',data:{...input,published:true,revision:'revision-1'}},true).books).toHaveLength(2);expect(currentAuthorSlug(new URL('https://astralink.in/authors/writer'))).toBe('writer');expect(currentAuthorSlug(new URL('https://astralink.in/authors/a%2fb'))).toBeUndefined();expect(authorFeedUrl('http://example.test/feed','https://astralink.in')).toBeNull();});});

describe('M03 existing Bookstore v1 envelope parity',()=>{
 const envelope=(data:unknown)=>({version:1,channel:'bookstore',data});
 it('requires an explicitly published revision; an approved empty revision is valid',()=>{
  for(const revision of [undefined,'','../x',42])expect(()=>parseAuthorFeed(envelope({published:true,revision,books:[],authors:[]}),true)).toThrow();
  expect(parseAuthorFeed(envelope({published:true,revision:'rev-empty',books:[],authors:[]}),true)).toEqual({books:[],authors:[]});
 });
 it('excludes absent publication markers and archived records and keeps legacy mode separate',()=>{
  const data={published:true,revision:'rev-1',books:[{id:'a',title:'A',authorName:'Writer',published:true},{id:'b',title:'B',authorName:'Writer'},{id:'c',title:'C',authorName:'Writer',published:true,archivedAt:'2026-01-01'}],authors:[{id:'author',name:'Writer',published:true,email:'private@example.test'},{id:'draft',name:'Draft'},{id:'hidden',name:'Hidden',published:true,showOnOurAuthors:false}]};
  const result=parseAuthorFeed(envelope(data),true);expect(result.books.map(b=>b.id)).toEqual(['a']);expect(result.authors.map(a=>a.id)).toEqual(['author']);expect(JSON.stringify(result)).not.toContain('private@example.test');
  expect(parseAuthorFeed(data,false).books.map(b=>b.id)).toEqual(['a','b']);
 });
 it('rejects malformed records, duplicate published book IDs, and the unaligned Admin API envelope',()=>{
  const d={published:true,revision:'rev-1',authors:[],books:[null]};
  expect(()=>parseAuthorFeed(envelope(d),true)).toThrow();
  const b={id:'b',title:'Book',authorName:'Writer',published:true};
  expect(()=>parseAuthorFeed(envelope({...d,books:[b,b]}),true)).toThrow();
  expect(()=>parseAuthorFeed({apiVersion:'bookstore.v1',schemaVersion:'1.0.0',items:[],pagination:{}},true)).toThrow();
 });
});
