// Approved editorial content only; never infer featured status, stock or promotions.
export type HomeSection = 'featured' | 'collections' | 'learning' | 'authors';
export type EditorialCollection = { enabled: true; id: string; title: string; description: string; bookIds: string[] };
export type FlyerTheme='ivory'|'ice'|'navy';
export type PublicFlyer={id:string;enabled:true;eyebrow:string;title:string;description:string;theme:FlyerTheme;bookIds:string[];collectionId?:string;cta:string};
export type PublicHomepage = {
  version: 1;
  published: true;
  hero?: { enabled: true; eyebrow: string; title: string; description: string; bookIds: string[] };
  flyers?:PublicFlyer[];
  sectionOrder: HomeSection[];
  featured?: { enabled: true; title: string; bookIds: string[] };
  collections: EditorialCollection[];
  learning?: { enabled: true; title: string; description: string; bookIds: string[] };
  authors?: { enabled: true; title: string; authorIds: string[] };
};
const obj = (x: unknown): Record<string,unknown> => x && typeof x==='object' && !Array.isArray(x) ? x as Record<string,unknown> : {};
const txt = (x: unknown,max: number) => typeof x==='string' ? x.trim().slice(0,max) : '';
const id = (x: unknown) => txt(x,128);
const refs = (x: unknown, allowed: Set<string>,max=12) => Array.isArray(x) ? [...new Set(x.slice(0,500).map(id).filter(v=>v && allowed.has(v)))].slice(0,max) : [];
const sections: HomeSection[] = ['featured','collections','learning','authors'];
export function projectHomepage(value: unknown, bookIds: Set<string>, authorIds: Set<string>): PublicHomepage | undefined {
  const r=obj(value);
  if(r.version!==1 || r.published!==true) return undefined;
  const hero=obj(r.hero), featured=obj(r.featured), learning=obj(r.learning), authors=obj(r.authors);
  const order=Array.isArray(r.sectionOrder) ? [...new Set(r.sectionOrder.filter((v):v is HomeSection=>sections.includes(v as HomeSection)))] : sections;
  const result: PublicHomepage={version:1,published:true,sectionOrder:order,collections:[]};
  if(hero.enabled===true && txt(hero.title,100)) result.hero={enabled:true,eyebrow:txt(hero.eyebrow,48),title:txt(hero.title,100),description:txt(hero.description,240),bookIds:refs(hero.bookIds,bookIds,3)};
  const featuredIds=refs(featured.bookIds,bookIds,8);
  if(featured.enabled===true && featuredIds.length) result.featured={enabled:true,title:txt(featured.title,80)||'Featured books',bookIds:featuredIds};
  const used=new Set<string>();
  if(Array.isArray(r.collections)) for(const raw of r.collections.slice(0,24)){
    const c=obj(raw),key=id(c.id),title=txt(c.title,80),books=refs(c.bookIds,bookIds,24);
    if(c.enabled!==true || !key || !title || !books.length || used.has(key))continue;
    used.add(key);result.collections.push({enabled:true,id:key,title,description:txt(c.description,180),bookIds:books});
    if(result.collections.length===6)break;
  }
  if(Array.isArray(r.flyers)){
    result.flyers=[];const seen=new Set<string>();
    for(const raw of r.flyers.slice(0,12)){
      const item=obj(raw),key=id(item.id),title=txt(item.title,80);
      if(item.enabled!==true||!key||!title||seen.has(key))continue;
      const ids=refs(item.bookIds,bookIds,3),collectionId=id(item.collectionId);
      const collection=result.collections.find(c=>c.id===collectionId);
      if(!ids.length&&!collection)continue;
      const theme:FlyerTheme=item.theme==='navy'||item.theme==='ice'?item.theme:'ivory';
      seen.add(key);result.flyers.push({id:key,enabled:true,eyebrow:txt(item.eyebrow,48)||'Astralink Books',title,description:txt(item.description,140),theme,bookIds:ids.length?ids:collection!.bookIds.slice(0,3),...(collection?{collectionId}:{}),cta:txt(item.cta,32)||'Explore books'});
      if(result.flyers.length===3)break;
    }
  }
  const learningIds=refs(learning.bookIds,bookIds,8);
  if(learning.enabled===true && learningIds.length) result.learning={enabled:true,title:txt(learning.title,80)||'Children’s learning',description:txt(learning.description,240),bookIds:learningIds};
  const spotlightIds=refs(authors.authorIds,authorIds,3);
  if(authors.enabled===true && spotlightIds.length) result.authors={enabled:true,title:txt(authors.title,80)||'Author spotlight',authorIds:spotlightIds};
  return result;
}
