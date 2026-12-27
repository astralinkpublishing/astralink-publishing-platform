import { projectHomepage, type PublicHomepage } from './homepageProjection';
import { projectProductMetadata, safeRecordId, type ProductMetadata } from './productMetadata';
type Raw = Record<string, unknown>;
const object = (v: unknown): Raw => v && typeof v === 'object' && !Array.isArray(v) ? v as Raw : {};
const str = (v: unknown) => typeof v === 'string' ? v.trim().slice(0,20000) : '';
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 9999999999 ? v : undefined;
const link = (v: unknown) => { try { const u = new URL(str(v)); return u.protocol === 'https:' && !u.username && !u.password ? u.href : ''; } catch { return ''; } };
const RASTER_DATA_IMAGE_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const image = (v: unknown) => {
  if (typeof v !== 'string') return '';
  const trimmed = v.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 600_000 && RASTER_DATA_IMAGE_RE.test(trimmed)) return trimmed;
  const s = trimmed.slice(0, 20000);
  return /^\/assets\/[\w./%-]+$/.test(s) && !s.includes('..') && !/%(?:2e|2f|5c|25)/i.test(s) ? s : link(s);
};
const color = (v: unknown) => /^#[0-9a-fA-F]{6}$/.test(str(v)) ? str(v) : undefined;

export interface PublicBookRecord extends ProductMetadata {
  id: string; displayOrder?: number; title: string; authorId: string; authorName: string;
  authorBio?: string; authorRole?: string; authorPhoto?: string; authorLocation?: string; authorTestimonial?: string;
  genre: string; language?: string; format?: string; price: number; mrp?: number; sellingPrice?: number; discountPercent?: number;
  isbn?: string; cover: string; description?: string; amazon: string; flipkart: string;
  kindle?: string; playbooks?: string; astralinkStore?: string; astralinkStoreEnabled?: boolean;
  spineColor?: string; coverBg?: string; accentColor?: string;
}
export interface PublicAuthorRecord {
  id: string; displayOrder?: number; name: string; photo: string; role: string; category: string;
  location: string; featuredBookTitle: string; bio: string; testimonial?: string;
  showOnOurAuthors: boolean; archivedAt?: string;
}
export interface PublicCatalogue { books: PublicBookRecord[]; authors: PublicAuthorRecord[]; homepage?: PublicHomepage }
export function projectPublicBook(value: unknown): PublicBookRecord | null {
  const r = object(value);
  if (!safeRecordId(r.id) || !str(r.title) || !str(r.authorName) || r.published === false || r.archivedAt) return null;
  return {
    ...projectProductMetadata(r), id: str(r.id), displayOrder: num(r.displayOrder), title: str(r.title), authorId: str(r.authorId), authorName: str(r.authorName),
    authorBio: str(r.authorBio), authorRole: str(r.authorRole), authorPhoto: image(r.authorPhoto),
    authorLocation: str(r.authorLocation), authorTestimonial: str(r.authorTestimonial), genre: str(r.genre).slice(0,120), language: str(r.language).slice(0,80) || undefined, format: str(r.format).slice(0,80) || undefined,
    price: num(r.price) ?? 0, mrp: num(r.mrp), sellingPrice: num(r.sellingPrice), discountPercent: num(r.discountPercent),
    isbn: str(r.isbn), cover: image(r.cover), description: str(r.description), amazon: link(r.amazon),
    flipkart: link(r.flipkart), kindle: link(r.kindle), playbooks: link(r.playbooks), astralinkStore: link(r.astralinkStore),
    astralinkStoreEnabled: r.astralinkStoreEnabled !== false, spineColor: color(r.spineColor), coverBg: color(r.coverBg), accentColor: color(r.accentColor),
  };
}
export function projectPublicAuthor(value: unknown): PublicAuthorRecord | null {
  const r = object(value);
  if (!safeRecordId(r.id) || !str(r.name) || r.published === false || r.showOnOurAuthors === false || r.archivedAt) return null;
  return {
    id: str(r.id), displayOrder: num(r.displayOrder), name: str(r.name), photo: image(r.photo), role: str(r.role),
    category: str(r.category), location: str(r.location), featuredBookTitle: str(r.featuredBookTitle),
    bio: str(r.bio), testimonial: str(r.testimonial), showOnOurAuthors: true,
  };
}
function ordered<T extends {displayOrder?: number; id: string}>(items: T[]) {
  return [...items].sort((a,b) => (a.displayOrder ?? 999999) - (b.displayOrder ?? 999999) || a.id.localeCompare(b.id));
}
export const sortAndNormalizeBooks = ordered<PublicBookRecord>;
export const sortAndNormalizeAuthors = ordered<PublicAuthorRecord>;
export function parsePublicCatalogue(value: unknown): PublicCatalogue {
  const r = object(value);
  if (!Array.isArray(r.books) || !Array.isArray(r.authors) || r.books.length > 10000 || r.authors.length > 10000) throw new Error('Invalid public catalogue');
  const books = ordered(r.books.map(projectPublicBook).filter((x): x is PublicBookRecord => x !== null));
  const authors = ordered(r.authors.map(projectPublicAuthor).filter((x): x is PublicAuthorRecord => x !== null));
  const unique=(ids:string[])=>new Set(ids).size===ids.length;
  if(!unique(books.map(b=>b.id))||!unique(authors.map(a=>a.id))||!unique(books.flatMap(b=>(b.editions??[]).flatMap(e=>e.medusaVariantId?[e.medusaVariantId]:[]))))throw new Error('Ambiguous public catalogue identity');
  const homepage = projectHomepage(r.homepage, new Set(books.map(b=>b.id)), new Set(authors.map(a=>a.id)));
  return {books, authors, ...(homepage ? {homepage} : {})};
}
