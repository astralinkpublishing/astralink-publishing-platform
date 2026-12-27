import {expect, it} from 'vitest';
import {computeDigest} from '../../server/catalogue/contract.mjs';
import {createReviewCatalogueFeed} from '../../server/catalogue/reviewFeed.mjs';
import {parseAuthorFeed} from '../../src/lib/authorCatalogue';

it('shows an approved directory edition without store IDs or a selling price', async () => {
  const book = {bookId:'title1',title:'First book',authorIds:['writer1'],editions:[{editionId:'ed1',format:'paperback'}]};
  const tables:Record<string,unknown> = {
    catalogue_authors:{authorId:'writer1',displayName:'Writer',status:'published',showOnOurAuthors:true},
    catalogue_books:{status:'published',publishedRevision:1},
    catalogue_publications:{active:true,bookId:'title1',publishedRevision:1,book,projectionDigest:computeDigest(book)},
  };
  const records = new Map<string,unknown>();
  const db = {
    collection:(key:string)=>({limit:()=>key}),doc:(path:string)=>path,
    runTransaction:(fn:Function)=>fn({get:(key:string)=>key in tables
      ? {docs:[{id:key==='catalogue_authors'?'writer1':'title1',data:()=>tables[key]}]}
      : {exists:records.has(key),data:()=>records.get(key)}}),
  };
  const feed = createReviewCatalogueFeed({db,auth:{}});
  await expect(feed.read()).rejects.toMatchObject({statusCode:503});
  const {digest} = await feed.preview();
  records.set('catalogue_feed_control/active',{digest,guardRevision:0});
  records.set('catalogue_feed_revisions/'+digest,{digest});
  const result = await feed.read();
  expect(parseAuthorFeed(result,true).books.map(b=>b.title)).toEqual(['First book']);
  expect(result.data.books[0]).not.toHaveProperty('sellingPrice');
  book.title='Unapproved edit';
  await expect(feed.read()).rejects.toMatchObject({statusCode:503});
});

it('reads opted-in public profiles only before directory migration and ignores private records',async()=>{
  const entries:Record<string,Record<string,unknown>>={
    authors_public:{
      writer:{name:'Author',showOnOurAuthors:true,featuredBookTitle:'Selected',email:'private@example.test'},
      hidden:{name:'Hidden',showOnOurAuthors:false},
    },
    books:{
      first:{authorId:'writer',title:'Selected',description:'Private',cover:'https://private.example.test'},
      other:{authorId:'writer',title:'Unlisted'},
      draft:{authorId:'writer',title:'Selected',status:'draft'},
      withdrawn:{authorId:'hidden',title:'Withdrawn',published:true},
    },
    catalogue_feed_revisions:{},
  };
  const db={
    collection:(key:string)=>({limit:()=>key}),doc:(path:string)=>path,
    runTransaction:(fn:Function)=>fn({get:(key:string)=>key in entries
      ? {docs:Object.entries(entries[key]).map(([id,value])=>({id,data:()=>value}))}
      : {exists:false}}),
  };
  const feed=createReviewCatalogueFeed({db,auth:{},allowPublicProfiles:true});
  const result=await feed.read();
  const data=parseAuthorFeed(result,true);
  expect(data.authors.map(item=>item.id)).toEqual(['writer']);
  expect(data.books.map(item=>item.title)).toEqual(['Selected']);
  expect(JSON.stringify(result)).not.toMatch(/private|hidden|withdrawn|unlisted/i);
  entries.catalogue_feed_revisions.previous={};
  await expect(feed.read()).rejects.toMatchObject({statusCode:503});
});
